import { ROUTES } from '@/app/paths.ts';
import type { Navigate } from '@/app/paths.ts';
import type { RouteParams } from '@/app/router.types.ts';
import { setAlert } from '@/components/alert/alert.ts';
import { ConfirmDialog } from '@/components/confirmDialog/confirmDialog.ts';
import { ApiError } from '@/modules/api/request.ts';
import { getPayoutSettings } from '@/modules/api/profile.ts';
import { createTier, getMyTiers, updateTier } from '@/modules/api/tiers.ts';
import type { SubscriptionTier } from '@/modules/api/tiers.ts';
import { checkSession, getSessionContext, isSessionCurrent, runSessionMutation, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { bindValidation, setFieldError } from '@/modules/validation/bindForm.ts';
import { maxLength, minLength, required } from '@/modules/validation/rules.ts';
import type { FormValues, Schema } from '@/modules/validation/validation.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatMoney, toMinor } from '@/utils/helpers/money.ts';
import { MINOR_IN_MAJOR } from '@/utils/helpers/money.constants.ts';
import { getTierPriceRules } from './tierPrice.ts';
import template from './newTier.hbs';

const newTierTemplate = (data: object) => template({
  descriptionHint: 'Расскажите, какие посты откроет этот уровень',
  priceNotice: 'Новая цена действует для новых подписчиков',
  accessHint: 'Подписчики увидят посты этого уровня и всех уровней ниже',
  ...data,
});

const NAME_ERROR = 'Введите от 3 до 64 символов';
const DESCRIPTION_ERROR = 'Введите не больше 1000 символов';
const MAX_PRICE = 999_999;
const PRICE_SETTINGS_ERROR = 'Не удалось получить минимальную цену. Попробуйте сохранить ещё раз';
const schema: Schema = {
  name: [(value) => minLength(3, NAME_ERROR)(value.trim()) ?? maxLength(64, NAME_ERROR)(value.trim())],
  description: [required('Введите описание уровня'), (value) => maxLength(1000, DESCRIPTION_ERROR)(value.trim())],
};

const invalidFields = new Map([
  ['invalid_name', ['name', NAME_ERROR]],
  ['invalid_description', ['description', DESCRIPTION_ERROR]],
]);

async function loadMinimumPrice(context: SessionContext, signal: AbortSignal): Promise<number | undefined> {
  const settings = await runSessionRequest(context, () => getPayoutSettings(signal));
  const minor = settings?.min_subscription_price_minor;
  if (typeof minor !== 'number' || !Number.isSafeInteger(minor) || minor <= 0 || minor > toMinor(MAX_PRICE)) {
    return undefined;
  }
  return Math.ceil(minor / MINOR_IN_MAJOR);
}

/** Возвращает страницу создания уровня в состоянии загрузки. */
export function renderNewTier(): string {
  return newTierTemplate({ loading: true, message: 'Загружаем форму…' });
}

/** Возвращает страницу редактирования в состоянии загрузки. */
export function renderEditTier(): string {
  return newTierTemplate({ editing: true, loading: true, message: 'Загружаем уровень…' });
}

const ARCHIVED = 'Уровень уже в архиве';
const MISSING = 'Уровень не найден';

type EditState = { tier: SubscriptionTier; items: SubscriptionTier[] };

function bindTierForm(root: HTMLElement, context: SessionContext, navigate: Navigate, signal: AbortSignal,
  initialMinimum: number | undefined, edit?: EditState): void {
  const form = requireElement<HTMLFormElement>(root, '.tier-form');
  const button = requireElement<HTMLButtonElement>(form, '[type="submit"]');
  const alert = requireElement<HTMLElement>(form, '[data-alert]');
  const check = requireElement<HTMLElement>(form, '[data-tier-check]');
  const status = requireElement<HTMLElement>(form, '.tier-form__status');
  const returnLinks = root.querySelectorAll<HTMLAnchorElement>('[data-tier-return]');
  const fields = form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
  const price = requireElement<HTMLInputElement>(form, '#tier-price');
  const description = requireElement<HTMLTextAreaElement>(form, '#tier-description');
  description.value = edit?.tier.description ?? '';
  const originalDescription = description.value;
  const priceHint = requireElement<HTMLElement>(form, '#tier-price-hint');
  const errorTitle = edit ? 'Не удалось сохранить изменения' : 'Не удалось создать уровень';
  const archiveButton = root.querySelector<HTMLButtonElement>('[data-archive-tier]');
  const archiveDialog = root.querySelector<HTMLDialogElement>('#tier-archive-dialog');
  let busy = false;
  let stopped = false;
  let refreshRequired = false;
  let currentTier = edit?.tier;
  let priceRules = edit && getTierPriceRules(edit.tier, edit.items);
  let minimum = initialMinimum;
  const rubles = new Intl.NumberFormat('ru');
  const rangeError = () => minimum === undefined
    ? 'Введите цену целым числом в рублях'
    : `Введите целое число от ${rubles.format(minimum)} до ${formatMoney(toMinor(MAX_PRICE))}`;
  const isPriceInRange = (value: number) => minimum !== undefined
    && Number.isInteger(value) && value >= minimum && value <= MAX_PRICE;
  const fixedPriceTooLow = () => 'Фиксированная цена ниже действующего минимума. Уровень можно архивировать';
  const unavailablePrice = () => {
    if (minimum === undefined || !priceRules || !currentTier) {
      return null;
    }
    if (priceRules.fixed) {
      return currentTier.price_minor < toMinor(minimum) ? fixedPriceTooLow() : null;
    }
    return priceRules.hasAllowedPrice(toMinor(minimum), toMinor(MAX_PRICE)) ? null
      : 'Минимальная стоимость и порядок уровней не позволяют выбрать цену. Уровень можно архивировать.';
  };
  const updatePriceHint = () => {
    priceHint.textContent = unavailablePrice() ?? (priceRules?.fixed
      ? 'Цена совпадает с ценой архивного уровня. Изменить её нельзя'
      : minimum === undefined ? PRICE_SETTINGS_ERROR
        : `Минимальная цена — ${formatMoney(toMinor(minimum))}. Уровни располагаются по возрастанию цены.`);
  };
  const refreshMinimum = async () => {
    const latest = await loadMinimumPrice(context, signal).catch(() => undefined);
    if (!signal.aborted && isSessionCurrent(context)) {
      minimum = latest;
      updatePriceHint();
    }
  };

  const setBusy = (pending: boolean, message = edit ? 'Сохраняем изменения…' : 'Создаём уровень…') => {
    busy = pending;
    button.disabled = pending || stopped;
    if (archiveButton) {
      archiveButton.disabled = pending || stopped;
    }
    fields.forEach((field) => { field.readOnly = pending; });
    price.readOnly ||= !!priceRules?.fixed;
    returnLinks.forEach((link) => { link.inert = pending; });
    status.textContent = pending ? message : '';
  };

  const stopEditing = (message: string) => {
    stopped = true;
    setAlert(alert, message, errorTitle);
  };

  async function refreshPrice(id: string): Promise<boolean> {
    refreshRequired = true;
    try {
      const page = await runSessionRequest(context, () => getMyTiers(signal));
      if (!page || signal.aborted) {
        return false;
      }
      refreshRequired = false;
      const latest = page.items.find((tier) => tier.id === id);
      if (!latest || latest.status === 'archived') {
        stopEditing(latest ? ARCHIVED : MISSING);
        return false;
      }
      currentTier = latest;
      priceRules = getTierPriceRules(latest, page.items);
      updatePriceHint();
      if (priceRules.fixed) {
        price.value = String(latest.price_minor / MINOR_IN_MAJOR);
      }
      return true;
    } catch {
      if (!signal.aborted && isSessionCurrent(context)) {
        setAlert(alert, 'Не удалось обновить список уровней. Попробуйте сохранить ещё раз', errorTitle);
      }
      return false;
    }
  }

  async function submit(values: FormValues): Promise<void> {
    if (busy || stopped || archiveDialog?.open || !isSessionCurrent(context)) {
      return;
    }
    setBusy(true);
    setAlert(alert, null);
    check.hidden = true;
    try {
      const input = {
        name: values.name.trim(),
        description: values.description.trim(),
        price_minor: toMinor(Number(values.price)),
      };
      const wasFixed = priceRules?.fixed;
      if (currentTier && (refreshRequired || unavailablePrice() || (!wasFixed && priceRules?.validate(input.price_minor)))) {
        if (!await refreshPrice(currentTier.id) || (!wasFixed && priceRules?.fixed)) {
          return;
        }
      }
      const update = edit && currentTier ? {
        name: input.name === edit.tier.name.trim() ? currentTier.name : input.name,
        description: input.description === originalDescription.trim() ? currentTier.description : input.description,
        price_minor: priceRules?.fixed || input.price_minor === edit.tier.price_minor
          ? currentTier.price_minor : input.price_minor,
        status: 'open' as const,
      } : null;
      if (update && currentTier && update.name === currentTier.name
        && update.description === currentTier.description && update.price_minor === currentTier.price_minor) {
        navigate(ROUTES.settingsTiers, { replace: true });
        return;
      }
      if (minimum === undefined) {
        await refreshMinimum();
        if (signal.aborted || !isSessionCurrent(context)) {
          return;
        }
        if (minimum === undefined) {
          setAlert(alert, PRICE_SETTINGS_ERROR, errorTitle);
          return;
        }
      }
      const unavailable = unavailablePrice();
      if (unavailable) {
        setAlert(alert, unavailable, errorTitle);
        return;
      }
      const effectivePrice = (update ?? input).price_minor;
      if ((!priceRules?.fixed && !/^\d+$/.test(values.price.trim())) || !isPriceInRange(effectivePrice / MINOR_IN_MAJOR)) {
        if (priceRules?.fixed) {
          setAlert(alert, fixedPriceTooLow(), errorTitle);
        } else {
          setFieldError(form, 'price', rangeError());
          price.focus();
        }
        return;
      }
      if (priceRules && !priceRules.fixed) {
        const priceError = priceRules.validate(effectivePrice);
        if (priceError) {
          setFieldError(form, 'price', priceError);
          price.focus();
          return;
        }
      }
      const tier = await runSessionMutation(context,
        () => currentTier && update ? updateTier(currentTier.id, update) : createTier(input));
      if (!signal.aborted && tier) {
        navigate(ROUTES.settingsTiers, { replace: true });
      }
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      if (error instanceof ApiError) {
        if (error.status === 400 && error.code === 'invalid_price') {
          await refreshMinimum();
          if (signal.aborted || !isSessionCurrent(context)) {
            return;
          }
          if (minimum === undefined) {
            setAlert(alert, PRICE_SETTINGS_ERROR, errorTitle);
          } else {
            const unavailable = unavailablePrice();
            if (unavailable || priceRules?.fixed) {
              setAlert(alert, unavailable ?? 'Сервер отклонил фиксированную цену. Уровень можно архивировать', errorTitle);
            } else {
              setFieldError(form, 'price', isPriceInRange(Number(price.value))
                ? 'Сервер отклонил цену. Проверьте стоимость и попробуйте ещё раз' : rangeError());
              price.focus();
            }
          }
          return;
        }
        if (error.isMutationResponseTimeout) {
          navigate(ROUTES.settingsTiers, { replace: true });
          return;
        }
        const fieldError = error.status === 400 ? invalidFields.get(error.code) : undefined;
        if (fieldError) {
          setFieldError(form, fieldError[0], fieldError[1]);
          return;
        }
        if (error.status === 409 && error.code === 'tier_price_taken') {
          setFieldError(form, 'price', 'У открытого уровня уже есть такая цена');
          return;
        }
        if (currentTier && error.status === 409 && error.code === 'tier_price_out_of_order') {
          if (await refreshPrice(currentTier.id) && priceRules && !priceRules.fixed) {
            const unavailable = unavailablePrice();
            if (unavailable) {
              setAlert(alert, unavailable, errorTitle);
            } else {
              setFieldError(form, 'price', priceRules.validate(toMinor(Number(price.value)))
                ?? 'Порядок уровней изменился. Проверьте цену');
            }
          }
          return;
        }
        if (currentTier && error.status === 409 && error.code === 'tier_archived') {
          stopEditing(ARCHIVED);
          return;
        }
        if (currentTier && error.status === 404 && error.code === 'tier_not_found') {
          stopEditing(MISSING);
          return;
        }
        if (error.isMutationTimeout) {
          setAlert(alert, edit ? 'Проверьте, сохранились ли изменения, прежде чем отправлять форму снова'
            : 'Проверьте, появился ли уровень в списке, прежде чем отправлять форму снова',
          edit ? 'Не удалось подтвердить сохранение' : 'Не удалось подтвердить создание');
          check.hidden = false;
          return;
        }
      }
      setAlert(alert, error instanceof ApiError ? error.text : 'Попробуйте ещё раз', errorTitle);
    } finally {
      setBusy(false);
    }
  }
  updatePriceHint();
  price.readOnly = !!priceRules?.fixed;
  if (archiveButton && archiveDialog) {
    const dialog = new ConfirmDialog(archiveDialog, true);
    const title = requireElement(archiveDialog, '.modal__title');
    const errorHeading = requireElement(archiveDialog, '[data-alert-title]');
    const checkArchive = requireElement<HTMLElement>(archiveDialog, '[data-confirm-check]');
    const archiveStatus = document.createElement('p');
    archiveStatus.className = 'tier-form__status';
    archiveStatus.setAttribute('role', 'status');
    checkArchive.after(archiveStatus);
    archiveButton.addEventListener('click', () => {
      if (busy || stopped || !currentTier || !isSessionCurrent(context)) {
        return;
      }
      const { id, name } = currentTier;
      title.textContent = `Архивировать уровень «${name}»?`;
      checkArchive.hidden = true;
      dialog.open(null, async () => {
        if (busy || !isSessionCurrent(context)) {
          return null;
        }
        setBusy(true, 'Архивируем уровень…');
        archiveStatus.textContent = 'Архивируем уровень…';
        checkArchive.hidden = true;
        try {
          const result = await runSessionMutation(context, () => updateTier(id, { status: 'archived' }));
          if (result && !signal.aborted) {
            navigate(ROUTES.settingsTiers, { replace: true });
          }
          return null;
        } catch (error) {
          if (signal.aborted) {
            return null;
          }
          errorHeading.textContent = 'Не удалось архивировать уровень';
          if (error instanceof ApiError) {
            if (error.isMutationResponseTimeout) {
              navigate(ROUTES.settingsTiers, { replace: true });
              return null;
            }
            if (error.isMutationTimeout) {
              errorHeading.textContent = 'Не удалось подтвердить архивацию';
              checkArchive.hidden = false;
              return 'Проверьте, есть ли у уровня пометка «В архиве»';
            }
            return error.code === 'tier_not_found' ? MISSING : error.text;
          }
          return 'Попробуйте ещё раз';
        } finally {
          archiveStatus.textContent = '';
          setBusy(false);
        }
      });
    }, { signal });
    signal.addEventListener('abort', () => dialog.destroy(), { once: true });
  }
  bindValidation(form, {
    ...schema,
    price: [(value) => {
      if (priceRules?.fixed || unavailablePrice()) {
        return null;
      }
      if (!/^\d+$/.test(value.trim()) || Number(value) > MAX_PRICE) {
        return rangeError();
      }
      // Неизменённая форма может закрыться без записи устаревшей цены.
      return minimum === undefined || (edit && toMinor(Number(value)) === edit.tier.price_minor)
        || isPriceInRange(Number(value)) ? null : rangeError();
    }],
  }, (values) => { void submit(values); });
}

function initTierForm(root: HTMLElement, navigate: Navigate, tierId?: string): () => void {
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  async function load(): Promise<void> {
    root.innerHTML = tierId ? renderEditTier() : renderNewTier();
    try {
      const profile = await checkSession();
      if (signal.aborted || !profile) {
        return;
      }
      const context = getSessionContext();
      if (!profile.author) {
        root.innerHTML = newTierTemplate({ editing: !!tierId,
          message: tierId ? 'Редактировать уровни подписки могут авторы' : 'Создавать уровни подписки могут авторы' });
        return;
      }
      if (context?.userId === profile.user.id) {
        const [page, minimum] = await Promise.all([
          tierId ? runSessionRequest(context, () => getMyTiers(signal)) : undefined,
          loadMinimumPrice(context, signal).catch(() => undefined),
        ]);
        if (signal.aborted || !isSessionCurrent(context)) {
          return;
        }
        let edit: EditState | undefined;
        if (tierId) {
          if (!page) {
            return;
          }
          const tier = page.items.find((item) => item.id === tierId);
          if (!tier || tier.status === 'archived') {
            root.innerHTML = newTierTemplate({ editing: true, message: tier ? ARCHIVED : MISSING });
            return;
          }
          edit = { tier, items: page.items };
        } else if (minimum === undefined) {
          throw new Error(PRICE_SETTINGS_ERROR);
        }
        root.innerHTML = newTierTemplate({ ready: true, editing: !!edit, tier: edit?.tier,
          price: edit && edit.tier.price_minor / MINOR_IN_MAJOR, priceHint: 'Уровни располагаются по возрастанию цены' });
        bindTierForm(root, context, navigate, signal, minimum, edit);
      }
    } catch {
      if (!signal.aborted) {
        root.innerHTML = newTierTemplate({ editing: !!tierId, message: 'Не удалось открыть форму', retry: true });
        requireElement(root, '[data-tier-retry]').addEventListener('click', () => { void load(); }, { once: true, signal });
      }
    }
  }
  void load();
  return () => lifecycle.abort();
}

/** Проверяет права автора перед открытием формы создания. */
export function initNewTier(root: HTMLElement, navigate: Navigate): () => void {
  return initTierForm(root, navigate);
}

/** Загружает редактируемый уровень по идентификатору. */
export function initEditTier(root: HTMLElement, navigate: Navigate, params: RouteParams): () => void {
  return initTierForm(root, navigate, params.id);
}
