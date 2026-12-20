import template from './paymentReturn.hbs';
import { ROUTES } from '@/app/paths.ts';
import { notifyPaidUpgrade } from '@/modules/payment/paymentFlow.subscriptionSync.ts';
import { getPaymentConfirmationUrl, readPaymentReturnContext } from '@/modules/payment/paymentFlow.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import { getPost } from '@/modules/api/posts.ts';
import { getPayment } from '@/modules/api/payments.ts';
import { ApiError } from '@/modules/api/request.ts';
import { loadSubscriptionOptions } from '@/modules/api/subscriptions.ts';
import type { PaymentReturnContext } from '@/modules/payment/paymentFlow.types.ts';
import { checkSession, expireSession } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import {
  PAYMENT_CHECK_INTERVAL, PAYMENT_CHECK_LIMIT, PAYMENT_MESSAGES,
  PAYMENT_CONTINUE_TEXT, PAYMENT_LOGIN_TEXT, PAYMENT_NETWORK_INTERVAL, PAYMENT_ORDER_ID, PAYMENT_ORDER_PARAM,
} from './paymentReturn.constants.ts';

export function renderPaymentReturn(): string {
  return template({ feed: ROUTES.feed, loading: PAYMENT_MESSAGES.loading[0] });
}

export function initPaymentReturn(root: HTMLElement): () => void {
  const orderId = new URLSearchParams(window.location.search).get(PAYMENT_ORDER_PARAM) ?? '';
  const statusBox = requireElement<HTMLElement>(root, '[data-payment-status]');
  const title = requireElement<HTMLElement>(statusBox, '[data-payment-title]');
  const detail = requireElement<HTMLElement>(statusBox, '[data-payment-detail]');
  const retry = requireElement<HTMLButtonElement>(root, '[data-payment-retry]');
  const continueLink = requireElement<HTMLAnchorElement>(root, '[data-payment-continue]');
  const summary = requireElement<HTMLElement>(root, '[data-payment-summary]');
  const card = requireElement<HTMLElement>(root, '.payment-return__card');
  const tier = requireElement<HTMLElement>(card, '[data-upgrade-tier]');
  const terms = requireElement<HTMLElement>(card, '[data-upgrade-terms]');
  const price = requireElement<HTMLElement>(terms, '[data-upgrade-price]');
  const period = requireElement<HTMLElement>(terms, '[data-upgrade-period]');
  const backAction = requireElement<HTMLAnchorElement>(card, '[data-payment-back]');
  const backLinks = root.querySelectorAll<HTMLAnchorElement>('[data-payment-back]');
  const controller = new AbortController();
  let deadline = 0;
  let timer: ReturnType<typeof setTimeout>;
  let confirmation: string | undefined;

  function show(
    state: keyof typeof PAYMENT_MESSAGES,
    [heading, description]: readonly [string, string] = PAYMENT_MESSAGES[state],
  ): void {
    statusBox.dataset.state = state;
    title.textContent = heading;
    detail.textContent = description;
    detail.hidden = !description;
    retry.hidden = state !== 'timeout' && state !== 'error';
    const needsLogin = state === 'unauthorized';
    continueLink.hidden = !needsLogin && !confirmation;
    continueLink.toggleAttribute('data-link', needsLogin);
    continueLink.textContent = needsLogin ? PAYMENT_LOGIN_TEXT : PAYMENT_CONTINUE_TEXT;
    continueLink.href = needsLogin
      ? `${ROUTES.login}?${new URLSearchParams({ [PAYMENT_ORDER_PARAM]: orderId })}`
      : confirmation ?? '#';
  }

  function schedule(delay: number): void {
    timer = setTimeout(() => {
      if (performance.now() >= deadline) {
        show('timeout');
      } else {
        void check();
      }
    }, Math.max(0, Math.min(delay, deadline - performance.now())));
  }

  async function showPaidSubscription(
    subscription: NonNullable<PaymentReturnContext['subscription']>, userId: string,
  ): Promise<void> {
    const { authorId, postId, upgradeTierId } = subscription;
    const [options, post] = await Promise.all([
      loadSubscriptionOptions(authorId, controller.signal, upgradeTierId ? undefined : postId).catch(() => null),
      upgradeTierId && postId ? getPost(postId).catch(() => null) : null,
    ]);
    if (controller.signal.aborted || authStore.getState().user?.id !== userId) {
      return;
    }
    const current = options?.current_subscription;
    if (!current) {
      show('paid', ['Оплата прошла', 'Не удалось получить срок подписки']);
      return;
    }
    const end = new Date(current.period_ends_at).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' });
    if (upgradeTierId) {
      if (current.tier.id !== upgradeTierId) {
        show('paid', ['Оплата прошла', 'Текущий уровень не совпадает с оплаченным.']);
        return;
      }
      card.dataset.upgradePaid = '';
      backAction.classList.replace('button_view_secondary', 'button_view_primary');
      tier.textContent = 'Подписка · ' + current.tier.name;
      tier.hidden = false;
      price.textContent = formatMoney(current.price_minor, current.currency);
      period.textContent = 'Подписка до ' + end;
      terms.hidden = false;
      const access = post ? (post.locked ? 'Пост пока закрыт.' : 'Теперь вы можете читать этот пост.')
        : postId ? 'Доступ к посту пока не удалось проверить.' : '';
      show('paid', ['Уровень повышен', access]);
      return;
    }
    show('paid', ['Подписка оформлена', `Уровень «${current.tier.name}». Подписка до ${end}`]);
  }

  async function check(): Promise<void> {
    try {
      const payment = await getPayment(orderId, controller.signal);
      if (controller.signal.aborted) {
        return;
      }
      const { status, confirmation_url: url } = payment;
      const waiting = status === 'pending' || status === 'processing';
      confirmation = waiting ? getPaymentConfirmationUrl(url) : undefined;
      const userId = authStore.getState().user?.id;
      const context = userId ? readPaymentReturnContext(userId, orderId) : null;
      if (context && summary.hidden) {
        summary.textContent = `${context.authorName} · ${formatMoney(context.amountMinor)}`;
        summary.hidden = false;
        backLinks.forEach((link) => {
          link.href = context.path;
          link.textContent = context.label;
        });
      }
      if (status === 'paid' && context && userId) {
        if (context.subscription) {
          show('paid');
          if (context.subscription.upgradeTierId) {
            summary.textContent = context.authorName;
            notifyPaidUpgrade({ userId, authorId: context.subscription.authorId });
          }
          await showPaidSubscription(context.subscription, userId);
        } else {
          show('paid', ['Пожертвование отправлено', '']);
        }
        return;
      }
      show(Object.hasOwn(PAYMENT_MESSAGES, status) ? status : 'error');
      if (waiting) {
        schedule(PAYMENT_CHECK_INTERVAL);
      }
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      const status = error instanceof ApiError ? error.status : undefined;
      if (status === 0) {
        schedule(PAYMENT_NETWORK_INTERVAL);
        return;
      }
      confirmation = undefined;
      if (status === 401 && authStore.getState().status === 'authenticated') {
        const expired = await expireSession().catch(() => false);
        if (!controller.signal.aborted) {
          show(expired ? 'unauthorized' : 'error');
        }
        return;
      }
      show(status === 401 ? 'unauthorized' : status === 404 ? 'unavailable' : 'error');
    }
  }

  async function start(): Promise<void> {
    show('loading');
    if (authStore.getState().status === 'unknown') {
      try {
        await checkSession();
      } catch {
        if (!controller.signal.aborted) {
          show('error');
        }
        return;
      }
    }
    if (controller.signal.aborted) {
      return;
    }
    if (authStore.getState().status === 'guest') {
      show('unauthorized');
      return;
    }
    deadline = performance.now() + PAYMENT_CHECK_LIMIT;
    await check();
  }

  if (PAYMENT_ORDER_ID.test(orderId)) {
    retry.addEventListener('click', () => void start(), { signal: controller.signal });
    void start();
  } else {
    show('invalid');
  }

  return () => {
    controller.abort();
    clearTimeout(timer);
  };
}
