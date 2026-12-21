import { createPayout } from '@/modules/api/profile.ts';
import type { PayoutRequestInput } from '@/modules/api/profile.types.ts';
import { ApiError } from '@/modules/api/request.ts';
import { checkSession, isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { ConfirmDialog } from '@/components/confirmDialog/confirmDialog.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { MINOR_IN_MAJOR } from '@/utils/helpers/money.constants.ts';
import { formatMoney, parseMoneyMinor } from '@/utils/helpers/money.ts';
import { PAYOUT_ACCEPTED, PAYOUT_CARD_REQUIRED, PAYOUT_REJECTIONS, PAYOUT_RETRY, PAYOUT_STORAGE_ERROR } from './payoutRequest.constants.ts';
import { readPendingPayout, savePendingPayout } from './payoutRequest.pending.ts';
import type { PayoutRequestData } from './payoutRequest.types.ts';

export function initPayoutRequest(root: HTMLElement, context: SessionContext, signal: AbortSignal, data: PayoutRequestData) {
  const panel = requireElement<HTMLElement>(root, '[data-payout-request]');
  const form = requireElement<HTMLFormElement>(panel, 'form');
  const input = requireElement<HTMLInputElement>(form, '#payout-amount');
  const status = requireElement<HTMLElement>(form, '#payout-request-status');
  const button = requireElement<HTMLButtonElement>(form, 'button');
  const dialog = new ConfirmDialog(requireElement<HTMLDialogElement>(panel, '#payout-request-confirm-dialog'), true);
  const isActive = () => !signal.aborted && isSessionCurrent(context);
  let pending: PayoutRequestInput | undefined;
  let storageAvailable = true;

  function show(message: string, error = true): void {
    status.textContent = message;
    status.hidden = !message;
    status.classList.toggle('settings__hint_error', error);
  }
  function sync(): void {
    const ready = data.getSettings()?.method_ready === true;
    panel.hidden = !pending && !ready && status.hidden;
    input.readOnly = !!pending;
    button.disabled = !storageAvailable || (!pending && !ready);
    button.textContent = pending ? 'Повторить запрос' : 'Продолжить';
  }
  function validate(amount: number): string | null {
    const settings = data.getSettings();
    if (!settings?.method_ready) {
      return PAYOUT_CARD_REQUIRED;
    }
    const available = data.getAvailableMinor();
    if (available === undefined) {
      return 'Дождитесь загрузки баланса';
    }
    const min = settings.min_withdrawal_minor;
    const max = Math.min(available, settings.max_withdrawal_minor);
    if (max < min) {
      return `Для вывода нужно не менее ${formatMoney(min)}`;
    }
    return amount < min || amount > max ? `Введите сумму от ${formatMoney(min)} до ${formatMoney(max)}` : null;
  }
  function retry(): string {
    show(PAYOUT_RETRY);
    return PAYOUT_RETRY;
  }
  function finish(message: string, accepted: boolean): string | null {
    data.refresh();
    show(message, !accepted);
    try {
      savePendingPayout(context.userId);
    } catch {
      return `${message}. ${PAYOUT_STORAGE_ERROR}`;
    }
    pending = undefined;
    if (accepted) {
      input.value = '';
    }
    sync();
    return null;
  }
  async function send(amount: number): Promise<string | null> {
    const profile = await checkSession().catch(() => undefined);
    if (!isActive()) {
      return null;
    }
    if (!profile?.author || profile.user.id !== context.userId) {
      return 'Не удалось подтвердить сессию автора';
    }
    if (!pending) {
      const validation = validate(amount);
      if (validation) {
        return validation;
      }
      const body = { amount_minor: amount, request_key: crypto.randomUUID() };
      try {
        savePendingPayout(context.userId, body);
      } catch {
        return PAYOUT_STORAGE_ERROR;
      }
      pending = body;
      sync();
    }
    const body = pending;
    try {
      const payout = await runSessionRequest(context, () => createPayout(body, signal));
      if (!isActive()) {
        return null;
      }
      return payout?.id ? finish(PAYOUT_ACCEPTED, true) : retry();
    } catch (error) {
      if (!isActive()) {
        return null;
      }
      if (!(error instanceof ApiError) || error.isCsrfError || ![400, 403, 404, 409].includes(error.status)) {
        return retry();
      }
      if (error.code === 'payout_method_required') {
        data.reloadSettings();
      }
      return finish(PAYOUT_REJECTIONS.get(error.code) ?? error.text, false);
    }
  }

  try {
    pending = readPendingPayout(context.userId);
    if (pending) {
      input.value = (pending.amount_minor / MINOR_IN_MAJOR).toFixed(2).replace('.', ',');
      show(PAYOUT_RETRY);
    }
  } catch {
    storageAvailable = false;
    show(PAYOUT_STORAGE_ERROR);
  }
  input.addEventListener('input', () => show('', false), { signal });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!isActive() || button.disabled) {
      return;
    }
    const amount = pending?.amount_minor ?? parseMoneyMinor(input.value.trim());
    if (amount === null) {
      show('Введите сумму в рублях, до двух знаков после запятой');
      return;
    }
    const validation = pending ? null : validate(amount);
    if (validation) {
      show(validation);
      return;
    }
    dialog.open(formatMoney(amount), () => send(amount));
  }, { signal });
  signal.addEventListener('abort', () => dialog.destroy(), { once: true });
  sync();
  return sync;
}
