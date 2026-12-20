import { matchRoute, postRoute, publicProfileRoute, ROUTES, subscriptionRoute } from '@/app/paths.ts';
import type { Navigate, NavigationPath } from '@/app/paths.ts';
import type { RouteParams } from '@/app/router.types.ts';
import { getPost } from '@/modules/api/posts.ts';
import { getPublicProfile } from '@/modules/api/profile.ts';
import { ApiError } from '@/modules/api/request.ts';
import { createSubscriptionPayment, loadSubscriptionOptions } from '@/modules/api/subscriptions.ts';
import type { SubscriptionPaymentInput } from '@/modules/api/subscriptions.types.ts';
import { checkSession, getSessionContext, runSessionMutation } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { listenForPaidUpgrade } from '@/modules/payment/paymentFlow.subscriptionSync.ts';
import { openPayment } from '@/modules/payment/paymentFlow.ts';
import type { PendingPayment } from '@/modules/payment/paymentFlow.types.ts';
import { bindAvatarFallback } from '@/modules/profile/avatarFallback.ts';
import { AVATAR_PLACEHOLDER } from '@/modules/profile/profile.constants.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import { createUuid } from '@/utils/helpers/uuid.ts';
import { TIER_SKELETON_CARDS } from '@/components/subscriptionTiers/subscriptionTiers.ts';
import subscriptionTemplate from './subscription.hbs';
import { readPendingSubscription, writePendingSubscription } from './subscription.pending.ts';

const CHOOSE = 'Выберите уровень';
const SUBSCRIBE = 'Оплата';
const UPGRADE = 'Повышение уровня';
const confirmationHint = (upgrade: boolean) => upgrade
  ? 'При повышении текущий период завершится и начнётся новый на 30 дней.'
  : 'Подписка действует 30 дней с момента оформления.';
const replacementText = (name: string) => `Новый уровень заменит «${name}»`;
let nextConfirmation: { href: string; replacement?: string } | undefined;
const subscriptionEndFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeStyle: 'short' });
const submissions = new Map<string, Promise<void>>();
const subscriptionTarget = (viewerId: string | undefined, authorId: string) => JSON.stringify([viewerId, authorId]);
const unavailableTiers = new Set(['subscription_tier_unavailable', 'tier_archived']);

/** Показывает экран выбора до загрузки данных автора. */
export function renderSubscription(): string {
  const search = new URLSearchParams(window.location.search);
  const postId = search.get('post_id') || undefined;
  const username = matchRoute(window.location.pathname)?.params.username;
  if (search.get('step') === 'confirm') {
    const hint = nextConfirmation?.href === window.location.pathname + window.location.search ? nextConfirmation : undefined;
    nextConfirmation = undefined;
    return subscriptionTemplate({
      heading: hint ? (hint.replacement ? UPGRADE : SUBSCRIBE) : 'Подтверждение',
      headingPlaceholder: hint ? undefined : SUBSCRIBE,
      confirmationLoading: true,
      replacement: hint?.replacement,
      confirmationHint: confirmationHint(!hint || !!hint.replacement),
    });
  }
  const backHref = postId ? postRoute(postId) : username && publicProfileRoute(username);
  return subscriptionTemplate({ heading: CHOOSE, backHref, postId, skeletonCards: TIER_SKELETON_CARDS });
}

/** Загружает профиль и показывает варианты подписки. */
export function initSubscription(root: HTMLElement, navigate: Navigate, { username }: RouteParams): () => void {
  const directConfirmation = !!root.querySelector('[data-confirmation-reserve]');
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  const search = new URLSearchParams(window.location.search);
  const postId = search.get('post_id') || undefined;
  const backHref = postId ? postRoute(postId) : publicProfileRoute(username);
  const route = subscriptionRoute(username);
  const contextQuery: Record<string, string> = postId ? { post_id: postId } : {};
  const selectedId = search.get('tier');
  const choiceHref = (id: string, confirm = false): NavigationPath =>
    `${route}?${new URLSearchParams({ ...contextQuery, tier: id, ...(confirm ? { step: 'confirm' } : {}) })}`;
  const unbindAvatar = bindAvatarFallback(root);
  const verifySession = () => checkSession().catch(() => {});
  let confirm: (() => Promise<void>) | undefined;
  let notice = '';
  let request = 0;
  let replacement: string | undefined;
  let authorId: string | undefined;

  async function load(reconciling = false): Promise<void> {
    const id = ++request;
    const current = () => !signal.aborted && id === request;
    confirm = undefined;
    if (!root.querySelector('[data-options-loading]')) {
      root.innerHTML = renderSubscription();
    }
    try {
      const post = postId ? await getPost(postId) : undefined;
      const { user, author } = post
        ? { user: post.author, author: true }
        : await getPublicProfile(username);
      if (!current()) {
        return;
      }
      if (postId && user.username !== username) {
        finish();
        return;
      }
      const confirming = search.get('step') === 'confirm';
      if (confirming) {
        await session;
      }
      const viewerId = authStore.getState().user?.id;
      const target = subscriptionTarget(viewerId, user.id);
      if (!reconciling) {
        await submissions.get(target);
      }
      if (!current()) {
        return;
      }
      const pending = confirming && viewerId ? readPendingSubscription(viewerId, user.id) : null;
      if (pending && (pending.body.tier_id !== selectedId || pending.body.post_id !== postId)) {
        const { tier_id: tier, post_id } = pending.body;
        const query = new URLSearchParams({ tier, step: 'confirm', ...(post_id ? { post_id } : {}) });
        navigate(`${route}?${query}`, { replace: true });
        return;
      }
      authorId = user.id;
      const options = author ? await loadSubscriptionOptions(user.id, signal, postId) : null;
      if (!current()) {
        return;
      }
      const subscription = options?.current_subscription;
      replacement = subscription ? replacementText(subscription.tier.name) : undefined;
      const items = options?.items.map((tier) => ({
        ...tier, price: formatMoney(tier.price_minor, tier.currency), selected: tier.id === selectedId,
      })) ?? [];
      const selected = confirming ? items.find((tier) => tier.selected) : undefined;
      const confirmation = pending ? {
        id: pending.body.tier_id,
        name: selected?.name ?? (subscription?.tier.id === pending.body.tier_id ? subscription.tier.name : 'выбранный ранее'),
        price: formatMoney(pending.body.expected_price_minor),
        price_minor: pending.body.expected_price_minor,
      } : selected;
      const upgrade = pending ? pending.body.action === 'upgrade' : !!subscription;
      const ownAuthor = viewerId === user.id;
      if (confirmation && !ownAuthor && !pending?.conflicted) {
        const purchase = { tier_id: confirmation.id, expected_price_minor: confirmation.price_minor, ...contextQuery };
        confirm = () => pay(viewerId, user.id, post, (savePaymentMethod) => {
          const common = { ...purchase, request_key: createUuid(), save_payment_method: savePaymentMethod };
          const body: SubscriptionPaymentInput = subscription ? {
            ...common,
            action: 'upgrade',
            expected_subscription_id: subscription.id,
            expected_current_tier_id: subscription.tier.id,
          } : { ...common, action: 'subscribe' };
          return {
            body,
            context: {
              path: backHref,
              label: postId ? 'Вернуться к посту' : 'Вернуться к профилю автора',
              authorName: user.nickname,
              amountMinor: confirmation.price_minor,
              subscription: { authorId: user.id, postId, upgradeTierId: subscription ? confirmation.id : undefined },
            },
          };
        });
      }
      const tiers = subscription
        ? [{ current: true, name: subscription.tier.name, price: formatMoney(subscription.price_minor, subscription.currency) }, ...items]
        : items;
      root.innerHTML = subscriptionTemplate({
        heading: confirmation ? (upgrade ? UPGRADE : SUBSCRIBE)
          : (subscription ? 'Выберите новый уровень' : CHOOSE),
        headingPlaceholder: confirmation && directConfirmation ? SUBSCRIBE : undefined,
        paymentLayout: !!confirmation,
        upgrade,
        paymentConsent: !!viewerId && (!!confirm || !!pending),
        pending,
        backHref: confirmation ? choiceHref(confirmation.id) : backHref,
        postId,
        confirmation,
        notice: ownAuthor ? 'Нельзя подписаться на себя' : (pending?.conflicted ? 'Не удалось сверить предыдущий платёж. Проверьте текущую подписку.'
            : notice || (pending ? 'Повторим запрос с прежней ценой и выбранным согласием.' : '')),
        canConfirm: !!confirm,
        sessionUnknown: authStore.getState().status === 'unknown',
        loginHref: authStore.getState().status === 'guest'
          ? `${ROUTES.login}?${new URLSearchParams({ ...contextQuery, subscribe_to: username })}` : undefined,
        replacement,
        confirmationHint: confirmationHint(upgrade),
        currentEnd: subscription && subscriptionEndFormat.format(new Date(subscription.period_ends_at)),
        author: { name: user.nickname, avatar: user.avatar_url ?? AVATAR_PLACEHOLDER },
        postTitle: post?.title,
        requiredTierName: post?.access_restriction?.required_tier?.name,
        tiers,
        message: items.length ? undefined : 'Нет доступных уровней подписки',
      });
    } catch (error) {
      if (current()) {
        if (postId && error instanceof ApiError && error.status === 404) {
          navigate(postRoute(postId), { replace: true });
        } else {
          root.innerHTML = subscriptionTemplate({ heading: CHOOSE, backHref, postId, retry: true,
            message: 'Не удалось загрузить уровни подписки' });
        }
      }
    }
  }

  function finish(): void {
    navigate(postId ? backHref : route, { replace: true });
  }

  async function pay(
    userId: string | undefined,
    authorId: string,
    post: Awaited<ReturnType<typeof getPost>> | undefined,
    createPending: (save: boolean) => PendingPayment<SubscriptionPaymentInput>,
  ): Promise<void> {
    const sessionContext = getSessionContext() ?? await verifySession().then(getSessionContext);
    if (!userId || sessionContext?.userId !== userId || userId === authorId || signal.aborted) {
      return;
    }
    const target = subscriptionTarget(userId, authorId);
    const saved = readPendingSubscription(userId, authorId);
    if (submissions.has(target) || saved?.conflicted || !root.querySelector('[data-subscription-confirm]')) {
      return;
    }
    const consent = requireElement<HTMLInputElement>(root, '[data-save-payment-method]');
    const button = requireElement<HTMLButtonElement>(root, '[data-subscription-confirm]');
    const message = requireElement<HTMLElement>(root, '[data-subscription-notice]');
    const pending = saved ?? createPending(consent.checked);
    let complete!: () => void;
    submissions.set(target, new Promise<void>((resolve) => { complete = resolve; }));
    consent.disabled = true;
    button.disabled = true;
    message.textContent = 'Готовим переход к оплате…';
    let redirecting = false;
    let sent = false;
    try {
      if (!saved && pending.body.action === 'upgrade' && post) {
        const latest = await getPost(post.id);
        if (signal.aborted || getSessionContext()?.userId !== userId) {
          return;
        }
        if (!latest.locked || latest.author.id !== authorId) {
          redirecting = true;
          finish();
          return;
        }
        const access = latest.access_restriction;
        if (access?.required_tier?.id !== post.access_restriction?.required_tier?.id
          || access?.lowest_available_price_minor !== post.access_restriction?.lowest_available_price_minor) {
          notice = 'Условия доступа к посту изменились. Проверьте доступные уровни.';
          await load(true);
          return;
        }
      }
      writePendingSubscription(userId, authorId, pending);
      sent = true;
      const result = await runSessionMutation(sessionContext, () => createSubscriptionPayment(authorId, pending.body));
      if (!signal.aborted && result?.payment_order_id) {
        const waiting = result.status === 'pending' || result.status === 'processing';
        openPayment(userId, result.payment_order_id, pending.context, waiting ? result.confirmation_url : undefined);
        writePendingSubscription(userId, authorId, null);
        redirecting = true;
      } else {
        message.textContent = 'Не удалось получить платёжный заказ. Повторите запрос.';
      }
    } catch (error) {
      const failure = error instanceof ApiError ? error : undefined;
      if (!sent) {
        if (!signal.aborted && getSessionContext()?.userId === userId) {
          if (failure?.status === 404 || failure?.status === 403) {
            finish();
          } else {
            message.textContent = 'Не удалось проверить доступ к посту. Попробуйте ещё раз.';
          }
        }
        return;
      }
      pending.conflicted = failure?.code === 'request_key_conflict';
      const rejected = failure && !failure.isCsrfError && !pending.conflicted && [400, 403, 404, 409].includes(failure.status);
      writePendingSubscription(userId, authorId, rejected ? null : pending);
      if (signal.aborted || authStore.getState().user?.id !== userId) {
        return;
      }
      if (rejected && postId && (failure.status === 404 || failure.code === 'post_access_changed')) {
        finish();
      } else if (rejected) {
        notice = unavailableTiers.has(failure.code) ? 'Этот уровень больше недоступен.'
          : 'Проверьте текущую подписку, доступные уровни и цены перед оплатой.';
        await load(true);
      } else if (pending.conflicted) {
        message.textContent = 'Не удалось сверить предыдущий платёж. Проверьте текущую подписку.';
      } else {
        message.textContent = failure?.isCsrfError ? failure.text : 'Повторите запрос с прежней ценой и выбранным согласием.';
      }
    } finally {
      submissions.delete(target);
      complete();
      if (!redirecting && sent) {
        button.textContent = 'Повторить запрос';
      }
      button.disabled = redirecting || !!pending.conflicted;
      consent.disabled = redirecting || sent;
    }
  }

  root.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-subscription-confirm]')) {
      void confirm?.();
      return;
    }
    const retrySession = event.target instanceof Element && event.target.closest<HTMLButtonElement>('[data-session-retry]');
    if (retrySession) {
      retrySession.disabled = true;
      void verifySession().finally(() => { retrySession.disabled = false; });
      return;
    }
    if (event.target instanceof Element && event.target.closest('[data-options-retry]')) {
      void load();
      return;
    }
    const link = event.target instanceof Element && event.target.closest('a[data-link]');
    if (selectedId && search.get('step') === 'confirm' && link && link.getAttribute('href') === choiceHref(selectedId)
      && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (history.state?.from === choiceHref(selectedId)) {
        history.back();
        return;
      }
      navigate(choiceHref(selectedId), { replace: true });
      return;
    }
    const button = event.target instanceof Element && event.target.closest<HTMLButtonElement>('[data-tier-id]');
    const id = button && button.dataset.tierId;
    if (id) {
      history.replaceState(history.state, '', choiceHref(id));
      const href = choiceHref(id, true);
      nextConfirmation = { href, replacement };
      navigate(href);
      nextConfirmation = undefined;
    }
  }, { capture: true, signal });
  const session = authStore.getState().status === 'unknown' ? verifySession() : undefined;
  const stopUpgradeSync = search.get('step') !== 'confirm' ? listenForPaidUpgrade((notice) => {
    if (notice.authorId === authorId && notice.userId === authStore.getState().user?.id) {
      void load();
    }
  }) : undefined;
  void load();
  return () => {
    lifecycle.abort();
    stopUpgradeSync?.();
    unbindAvatar();
  };
}
