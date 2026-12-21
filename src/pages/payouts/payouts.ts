import { ROUTES } from '@/app/paths.ts';
import { ConfirmDialog } from '@/components/confirmDialog/confirmDialog.ts';
import { bindPayoutMethod, getPayoutSettings, revokePayoutMethod } from '@/modules/api/profile.ts';
import { checkSession, getSessionContext, isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { PayoutSettings } from '@/modules/api/profile.types.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import profileBalanceTemplate from '@/pages/profile/profileBalance.hbs';
import { bindProfileBalance } from '@/pages/profile/profileBalance.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { PAYOUT_WIDGET_ID, PAYOUT_WIDGET_TIMEOUT_MS } from './payouts.constants.ts';
import payoutsTemplate from './payouts.hbs';
import { initPayoutHistory } from './payoutHistory.ts';
import payoutRequestTemplate from './payoutRequest.hbs';
import { initPayoutRequest } from './payoutRequest.ts';
import './payoutHistory.css';
import { loadPayoutWidget } from './payoutWidget.ts';
import type { PayoutWidget } from './payoutWidget.types.ts';
import '@/styles/payouts.css';

export function renderPayouts(): string {
  return payoutsTemplate({
    profilePath: ROUTES.profile,
    widgetId: PAYOUT_WIDGET_ID,
    balanceHtml: profileBalanceTemplate({}),
    requestHtml: payoutRequestTemplate({}),
  });
}

export function initPayouts(root: HTMLElement): () => void {
  const author = requireElement<HTMLElement>(root, '[data-payouts-author]');
  const authorContent = author.innerHTML;
  const status = requireElement<HTMLElement>(root, '[data-payouts-status]');
  const retry = requireElement<HTMLElement>(root, '[data-payouts-retry]');
  const retryButton = requireElement<HTMLButtonElement>(retry, 'button');
  const consentPanel = requireElement<HTMLElement>(root, '[data-payout-consent-panel]');
  const consent = requireElement<HTMLInputElement>(consentPanel, 'input');
  const bind = requireElement<HTMLButtonElement>(consentPanel, 'button');
  const card = requireElement<HTMLElement>(root, '[data-payout-card]');
  const mask = requireElement<HTMLElement>(card, '[data-payout-mask]');
  const revoke = requireElement<HTMLButtonElement>(card, 'button');
  const dialog = new ConfirmDialog(requireElement<HTMLDialogElement>(root, '#payout-revoke-dialog'), true);
  const widgetPanel = requireElement<HTMLElement>(root, '[data-payout-widget-panel]');
  const slot = requireElement<HTMLElement>(widgetPanel, `#${PAYOUT_WIDGET_ID}`);
  const cancel = requireElement<HTMLButtonElement>(widgetPanel, 'button');
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let authorId: string | undefined;
  let accountId: string | undefined;
  let attempt: AbortController | undefined;
  let widget: PayoutWidget | undefined;
  let dataContext: SessionContext | undefined;
  let dataLifecycle: AbortController | undefined;
  let payoutSettings: PayoutSettings | undefined;
  let syncRequest: (() => void) | undefined;

  function bindAuthorData(context: SessionContext): void {
    if (dataContext === context) {
      return;
    }
    dataLifecycle?.abort();
    dataContext = context;
    dataLifecycle = new AbortController();
    author.innerHTML = authorContent;
    author.hidden = false;
    const balance = bindProfileBalance(author, context);
    dataLifecycle.signal.addEventListener('abort', balance.dispose, { once: true });
    const refreshHistory = initPayoutHistory(author, context, dataLifecycle.signal, balance.refresh);
    syncRequest = initPayoutRequest(author, context, dataLifecycle.signal, {
      getSettings: () => payoutSettings,
      getAvailableMinor: balance.getAvailableMinor,
      refresh: () => {
        void balance.refresh();
        refreshHistory();
      },
      reloadSettings: () => { void load(); },
    });
  }

  function setStatus(message: string, error = false): void {
    status.textContent = message;
    status.classList.toggle('settings__hint_error', error);
  }

  const load = async () => {
    retry.hidden = true;
    consentPanel.hidden = true;
    card.hidden = true;
    payoutSettings = undefined;
    syncRequest?.();
    setStatus('Загрузка…');
    let checkingAccess = true;
    try {
      const profile = await checkSession();
      const context = getSessionContext();
      if (signal.aborted || !profile || context?.userId !== profile.user.id) {
        return;
      }
      if (!profile.author) {
        author.hidden = true;
        dataLifecycle?.abort();
        dataContext = undefined;
        setStatus('Выплаты доступны авторам');
        return;
      }
      checkingAccess = false;
      bindAuthorData(context);
      const settings = await runSessionRequest(context, () => getPayoutSettings(signal));
      if (signal.aborted || !settings || !isSessionCurrent(context)) {
        return;
      }
      payoutSettings = settings;
      syncRequest?.();
      authorId = profile.user.id;
      accountId = settings.account_id;
      const { method_ready: ready, last4, card_type: cardType } = settings;
      mask.textContent = last4 ? `${cardType || 'Карта'} •••• ${last4}` : cardType || 'Банковская карта';
      card.hidden = !ready;
      consentPanel.hidden = ready || !accountId;
      setStatus(ready ? 'Карта для выплат привязана'
        : accountId ? 'Карта для выплат не привязана' : 'Привязка карты пока недоступна');
      return settings;
    } catch {
      if (!signal.aborted) {
        setStatus(checkingAccess ? 'Не удалось проверить доступ к выплатам' : 'Не удалось загрузить настройки выплат', true);
        retry.hidden = false;
      }
    }
  };

  function closeWidget(): void {
    attempt?.abort();
    attempt = undefined;
    widget?.clearListeners();
    widget = undefined;
    slot.replaceChildren();
    widgetPanel.hidden = true;
  }

  function showConsent(message: string, error = false): void {
    closeWidget();
    consentPanel.hidden = false;
    setStatus(message, error);
    bind.focus();
  }

  async function updateMethod(action: () => Promise<void>, expectedReady: boolean): Promise<void> {
    consentPanel.hidden = true;
    card.hidden = true;
    consent.checked = false;
    bind.disabled = true;
    setStatus('Сохраняем изменения…');
    const sameAuthor = await checkSession().then((profile) => !!profile?.author && profile.user.id === authorId, () => false);
    if (sameAuthor && !signal.aborted) {
      await action().catch(() => undefined);
    }
    if (signal.aborted) {
      return;
    }
    const settings = await load();
    if (settings && !signal.aborted && settings.method_ready !== expectedReady) {
      setStatus(expectedReady ? 'Не удалось привязать карту' : 'Не удалось отвязать карту', true);
    }
  }

  async function openWidget(payoutAccount: string): Promise<void> {
    const current = new AbortController();
    attempt = current;
    consentPanel.hidden = true;
    widgetPanel.hidden = false;
    setStatus('Загружаем форму ЮKassa…');
    cancel.focus();
    const fail = () => {
      if (!current.signal.aborted) {
        showConsent('Не удалось завершить привязку в ЮKassa. Попробуйте ещё раз', true);
      }
    };
    const timer = window.setTimeout(fail, PAYOUT_WIDGET_TIMEOUT_MS);
    current.signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
    try {
      const Widget = await loadPayoutWidget();
      if (current.signal.aborted) {
        return;
      }
      widget = new Widget({
        type: 'payout',
        account_id: payoutAccount,
        success_callback: ({ payout_token, last4, card_type }) => {
          if (current.signal.aborted) {
            return;
          }
          closeWidget();
          void updateMethod(() => bindPayoutMethod({ payout_token, last4, card_type, consent: true }, signal), true);
        },
        error_callback: fail,
      });
      await widget.render(slot.id);
      if (!current.signal.aborted) {
        setStatus('Введите реквизиты карты в форме ЮKassa');
      }
    } catch {
      fail();
    } finally {
      window.clearTimeout(timer);
    }
  }

  retryButton.addEventListener('click', () => { void load(); }, { signal });
  consent.addEventListener('change', () => { bind.disabled = !consent.checked; }, { signal });
  bind.addEventListener('click', () => {
    if (accountId && consent.checked && !consentPanel.hidden) {
      void openWidget(accountId);
    }
  }, { signal });
  cancel.addEventListener('click', () => showConsent('Карта для выплат не привязана'), { signal });
  revoke.addEventListener('click', () => dialog.open(null, async () => {
    await updateMethod(() => revokePayoutMethod(signal), false);
    return null;
  }), { signal });

  void load();
  return () => {
    lifecycle.abort();
    dataLifecycle?.abort();
    closeWidget();
    dialog.destroy();
  };
}
