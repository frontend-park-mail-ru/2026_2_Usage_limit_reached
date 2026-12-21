import postTemplate from './post.hbs';
import { requireElement } from '@/utils/helpers/dom.ts';
import { formatPostDate } from '@/utils/helpers/posts.ts';
import { formatCompactCount } from '@/utils/helpers/compactCount.ts';
import { formatMoney } from '@/utils/helpers/money.ts';
import { getAttachmentUrl } from '@/utils/helpers/attachments.ts';
import { addPostSourceToLinks, getPostReturnPath, getPostReturnSource, getUnavailableBackLink, withPostReturnPath } from '@/utils/helpers/postNavigation.ts';
import {
  checkSession,
  getSessionContext,
  getSessionVersion,
  isSessionCurrent,
  runSessionMutation,
  runSessionRequest,
} from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import { loadOfflinePost, StalePostReadError } from '@/modules/offline/offline.pages.ts';
import { bindOfflineRecovery, watchOfflineExpiry } from '@/modules/offline/offline.recovery.ts';
import { getOfflineDeadline } from '@/modules/offline/offline.deadline.ts';
import { expireOfflinePublications } from '@/modules/offline/offline.storage.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import {
  createPostComment, deletePost, deletePostComment, getPost, recordPostView, setPostCommentLike, updatePostComment,
} from '@/modules/api/posts.ts';
import type { ListedPostComment, Post } from '@/modules/api/posts.types.ts';
import type { PostCommentActions } from '@/components/postComments/postCommentActions.types.ts';
import { ApiError } from '@/modules/api/request.ts';
import { sanitizeHtml } from '@/modules/sanitize/sanitize.ts';
import { bindLockedLike } from '@/components/likeButton/likeAccessDialog.ts';
import { bindPostAttachments } from './postAttachments.ts';
import { bindPostComments, showCommentContextError } from '@/components/postComments/postComments.ts';
import { AVATAR_PLACEHOLDER } from '@/modules/profile/profile.constants.ts';
import { bindAvatarFallback } from '@/modules/profile/avatarFallback.ts';
import { ActionMenu } from '@/components/actionMenu/actionMenu.ts';
import { ConfirmDialog } from '@/components/confirmDialog/confirmDialog.ts';
import { DonateDialog } from '@/components/donateDialog/donateDialog.ts';
import { LikeButton } from '@/components/likeButton/likeButton.ts';
import { sendLike } from '@/components/likeButton/sendLike.ts';
import { showToast } from '@/components/toast/toast.ts';
import { ROUTES, matchRoute, postEditRoute, postRoute, publicProfileRoute, subscriptionRoute } from '@/app/paths.ts';
import type { Navigate } from '@/app/paths.ts';
import type { RouteParams } from '@/app/router.types.ts';
import type { SetRefreshNotice } from '@/components/refreshNotice/refreshNotice.types.ts';
import {
  DELETED_MESSAGE,
  DELETE_ERROR,
  DELETE_NETWORK_ERROR,
  LOADING_MESSAGE,
  LOAD_ERROR,
  POST_MENU_ITEMS,
} from './post.constants.ts';

/** Возвращает скелетон публикации для первого кадра. */
export function renderPost(): string {
  return postTemplate({ message: LOADING_MESSAGE, loading: true, skeletonSections: [1, 2, 3] });
}

/**
 * Данные поста для шаблона.
 * @param post
 * @param isOwner
 */
function buildViewModel(post: Post, isOwner: boolean) {
  const publishedAt = post.published_at ?? '';
  return {
    authorName: post.author.nickname,
    authorHref: publicProfileRoute(post.author.username),
    avatarUrl: post.author.avatar_url ?? AVATAR_PLACEHOLDER,
    publishedAt,
    dateLabel: publishedAt ? formatPostDate(publishedAt) : '',
    title: post.title,
    likesCount: post.likes_count,
    likesCountLabel: formatCompactCount(post.likes_count),
    liked: post.liked_by_user,
    isOwner,
    menuItems: POST_MENU_ITEMS,
  };
}

/** Готовит причину ограничения и условия доступа к закрытому посту. */
function buildAccessNote(restriction: Post['access_restriction']) {
  switch (restriction?.reason) {
    case 'subscription_required':
      return {
        message: `Для доступа нужен уровень «${restriction.required_tier.name}» или выше`,
        detail: restriction.lowest_available_price_minor === null ? undefined
          : `От ${formatMoney(restriction.lowest_available_price_minor, restriction.currency)} за 30 дней`,
      };
    case 'upgrade_required':
      return {
        message: `Нужен уровень «${restriction.required_tier.name}»`,
        detail: restriction.current_tier ? `Ваш уровень — «${restriction.current_tier.name}»` : undefined,
      };
    case 'no_eligible_tier':
      return {
        message: 'Подписка для этого поста недоступна',
        detail: 'Сейчас нет уровня, который можно выбрать для доступа к посту.',
      };
    default:
      return { message: 'У вас нет доступа к этой публикации' };
  }
}

/**
 * @param root
 */
function bindBackLink(root: HTMLElement): void {
  const link = requireElement<HTMLAnchorElement>(root, '[data-back]');
  const source = getPostReturnSource();
  const returnTo = source ?? ROUTES.feed;
  const pattern = matchRoute(returnTo.split('?')[0])?.pattern;
  const fromProfile = pattern === ROUTES.profile || pattern === ROUTES.publicProfile;
  link.href = returnTo;
  link.textContent = pattern === ROUTES.notifications ? '← Уведомления' : fromProfile ? '← Профиль' : '← Лента';
  if (source) {
    const desktopLabel = document.createElement('span');
    desktopLabel.className = 'post-page__back-desktop';
    desktopLabel.textContent = link.textContent;
    const mobileLabel = document.createElement('span');
    mobileLabel.className = 'post-page__back-mobile';
    mobileLabel.textContent = '← Назад';
    link.replaceChildren(desktopLabel, mobileLabel);
  }
  link.addEventListener('click', (event) => {
    if (!event.defaultPrevented && event.button === 0
      && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
      && history.state?.from === returnTo) {
      event.preventDefault();
      history.back();
    }
  });
}

/**
 * Удаляет пост и возвращает текст ошибки или null.
 * @param id
 * @param navigate
 * @param context
 * @param isActive
 */
async function removePost(id: string, navigate: Navigate, context: SessionContext, isActive: () => boolean): Promise<string | null> {
  try {
    const deleted = await runSessionMutation(context, async () => {
      try {
        await deletePost(id);
      } catch (error) {
        if (!(error instanceof ApiError) || error.isCsrfError || error.status !== 404) {
          throw error;
        }
      }
      return true;
    });
    if (!deleted || !isActive()) {
      return null;
    }
  } catch (err) {
    if (!isActive() || !isSessionCurrent(context)) {
      return null;
    }
    if (!(err instanceof ApiError)) {
      throw err;
    }
    if (err.isUnauthorized) {
      return null;
    }
    if (err.isCsrfError || err.isMutationTimeout) {
      return err.text;
    }
    if (err.status !== 404) {
      return err.status === 0 ? DELETE_NETWORK_ERROR : DELETE_ERROR;
    }
  }
  showToast(DELETED_MESSAGE);
  navigate(ROUTES.profile);
  return null;
}

/**
 * Подключает меню автора и окно удаления.
 * @param root
 * @param post
 * @param navigate
 * @param beforeAction
 */
function bindOwnerActions(root: HTMLElement, post: Post, navigate: Navigate, beforeAction: () => boolean): (() => void) | undefined {
  const context = getSessionContext();
  if (!context || context.userId !== post.author.id) {
    return;
  }
  const page = root.firstElementChild;
  const isActive = () => root.firstElementChild === page;
  const dialog = new ConfirmDialog(requireElement<HTMLDialogElement>(root, '#post-page-delete-dialog'));
  const menu = new ActionMenu(requireElement<HTMLElement>(root, '.post-page__menu'), (action) => {
    if (!beforeAction()) {
      return;
    }
    if (action === 'edit') {
      navigate(withPostReturnPath(postEditRoute(post.id), getPostReturnPath()));
    } else if (action === 'delete') {
      dialog.open(post.title, () => beforeAction() ? removePost(post.id, navigate, context, isActive) : Promise.resolve(null));
    }
  });
  return () => {
    menu.destroy();
    dialog.destroy();
  };
}

/**
 * Подключает кнопку «Пожертвовать».
 * @param root
 * @param post
 * @param beforeAction
 * @param isSessionValid
 */
function bindDonate(root: HTMLElement, post: Post, beforeAction: () => boolean, isSessionValid: () => boolean): DonateDialog {
  const dialog = new DonateDialog(requireElement<HTMLDialogElement>(root, '.donate-dialog'), isSessionValid);
  requireElement(root, '[data-donate]').addEventListener('click', () => {
    if (beforeAction()) {
      dialog.open(post.author, post.id, postRoute(post.id), 'Вернуться к посту');
    }
  });
  return dialog;
}

/**
 * Подключает кнопку лайка.
 * @param root
 * @param post
 * @param beforeAction
 */
function bindLike(root: HTMLElement, post: Post, beforeAction: () => boolean): void {
  const button = requireElement<HTMLButtonElement>(root, '.like-button');
  const context = getSessionContext();
  if (!context) {
    button.addEventListener('click', beforeAction);
    return;
  }
  const page = root.firstElementChild;
  const isActive = () => root.firstElementChild === page;
  const state = {
    likes_count: post.likes_count,
    liked_by_user: post.liked_by_user,
  };
  new LikeButton(button, state, (liked) => beforeAction()
    ? sendLike(post.id, liked, context, isActive)
    : Promise.resolve(null));
}

/**
 * Загружает пост и показывает его.
 * @param root
 * @param navigate
 * @param params
 */
export function initPost(root: HTMLElement, navigate: Navigate, params: RouteParams, setRefreshNotice: SetRefreshNotice): () => void {
  const unbindAvatarFallback = bindAvatarFallback(root);
  let viewRequest: AbortController | undefined;
  let hasRenderedPost = false;
  const commentId = new URLSearchParams(window.location.search).get('comment_id');
  let commentScrolled = false;
  let active = true;
  let request = 0;
  let disposeActions: (() => void) | undefined;
  let disposeBody: (() => void) | undefined;
  let renderedSession: string | undefined;
  let offline = false;
  let needsRetry = false;
  let busy = false;
  let recoverAfterLoad = false;
  let donateDialog: DonateDialog | undefined;
  let offlinePost: Post | undefined;
  const expiry = watchOfflineExpiry(() => {
    if (!offlinePost) {
      return undefined;
    }
    const deadline = getOfflineDeadline(offlinePost.offline_cache_until);
    if (deadline === undefined) {
      offlinePost = undefined;
      root.innerHTML = postTemplate({ message: LOAD_ERROR, isError: true });
      bindBackLink(root);
      void expireOfflinePublications(() => active);
    }
    return deadline;
  });
  const sessionKey = () => {
    const { status, user } = authStore.getState();
    return status + (user?.id ?? '');
  };

  const retryLoad = () => { void load({ allowView: true }); };
  const load = async ({ allowView = false, recovery }: {
    allowView?: boolean;
    recovery?: { draft?: string; result: Post | ApiError; version: number };
  } = {}) => {
    const draft = recovery?.draft;
    const id = ++request;
    const keepOffline = offlinePost && renderedSession === sessionKey()
      && getOfflineDeadline(offlinePost.offline_cache_until) !== undefined;
    busy = true;
    setRefreshNotice(needsRetry ? { pending: true } : null, retryLoad);
    const isCurrent = () => active && request === id;
    disposeBody?.();
    disposeBody = undefined;
    disposeActions?.();
    disposeActions = undefined;
    donateDialog = undefined;
    if (!keepOffline) {
      offlinePost = undefined;
      renderedSession = undefined;
      if (!root.querySelector('.post-page__skeleton')) {
        root.innerHTML = renderPost();
        bindBackLink(root);
      } else if (id === 1) {
        bindBackLink(root);
      }
    }
    const loadingCard = root.querySelector('.post-page__card');
    loadingCard?.setAttribute('aria-busy', 'true');

    try {
      await checkSession().catch(() => undefined);
      if (!isCurrent()) {
        return;
      }
      const version = getSessionVersion();
      if (recovery && recovery.version !== version) {
        void load();
        return;
      }
      let post: Post;
      let hasOfflineAttachments: boolean;
      const postId = params.id ?? '';
      const isCurrentSession = () => isCurrent() && version === getSessionVersion();
      try {
        const result = await loadOfflinePost(postId, async () => {
          if (recovery?.result instanceof ApiError) {
            throw recovery.result;
          }
          return recovery?.result ?? getPost(postId);
        }, isCurrentSession).catch((error: unknown) => {
          if (!(error instanceof StalePostReadError) || !isCurrentSession()) {
            throw error;
          }
          return loadOfflinePost(postId, () => {
            if (!isCurrentSession()) {
              throw error;
            }
            return getPost(postId);
          }, isCurrentSession);
        });
        if (!isCurrentSession()) {
          if (isCurrent()) {
            void load();
          }
          return;
        }
        if (commentId && result.status !== 'published') {
          throw new ApiError(404, 'post_not_found');
        }
        post = result;
        offline = result.savedAt !== undefined || !navigator.onLine;
        hasOfflineAttachments = !!result.hasAttachments;
        needsRetry = offline;
      } catch (error) {
        if (!isCurrent()) {
          return;
        }
        if (version !== getSessionVersion()) {
          void load();
          return;
        }
        offlinePost = undefined;
        const status = error instanceof ApiError ? error.status : undefined;
        needsRetry = !(error instanceof ApiError && [400, 401, 403, 404].includes(error.status));
        const restricted = status === 403;
        const unavailable = restricted || status === 400 || status === 404;
        root.innerHTML = unavailable
          ? postTemplate({ unavailable: true, restricted, back: getUnavailableBackLink(), showCommentDraft: draft !== undefined })
          : postTemplate({ message: LOAD_ERROR, isError: true });
        if (unavailable) {
          renderedSession = sessionKey();
        } else {
          bindBackLink(root);
        }
        return;
      }
      offlinePost = undefined;
      const context = getSessionContext();
      const isOwner = context?.userId === post.author.id;
      if (isOwner && post.status !== 'published') {
        navigate(withPostReturnPath(postEditRoute(post.id), getPostReturnPath()), { replace: true });
        return;
      }
      const onPostRendered = () => {
        const firstRender = !hasRenderedPost;
        hasRenderedPost = true;
        // Просмотр возможен при открытии или ручном повторе до первого показа поста.
        if (allowView && firstRender && isCurrent() && !offline && navigator.onLine && post.id === params.id
          && post.status === 'published' && context && !isOwner && isSessionCurrent(context)) {
          const controller = new AbortController();
          viewRequest = controller;
          void recordPostView(post.id, controller.signal).catch((error: unknown) => {
            // Сбой фоновой записи сам по себе не подтверждает завершение сессии.
            if (error instanceof ApiError && error.isUnauthorized && isCurrent() && !controller.signal.aborted
              && isSessionCurrent(context) && version === getSessionVersion()) {
              void checkSession().catch(() => undefined);
            }
          });
        }
      };
      const beforeAction = () => {
        if (!isCurrent() || offline) {
          return false;
        }
        if (authStore.getState().status === 'guest') {
          navigate(ROUTES.login);
          return false;
        }
        if (context && isSessionCurrent(context)) {
          return true;
        }
        showToast('Не удалось подтвердить сессию. Проверяем её ещё раз', 'error');
        void load();
        return false;
      };

      renderedSession = sessionKey();
      document.title = post.title;
      if (post.locked) {
        const lockedCoverUrl = !offline && post.cover_url ? getAttachmentUrl(post.cover_url) : null;
        const reason = post.access_restriction?.reason;
        const accessAction = !offline && post.status === 'published' ? (
          reason === 'subscription_required' ? 'Выбрать подписку'
            : reason === 'upgrade_required' ? 'Повысить уровень' : undefined
        ) : undefined;
        root.innerHTML = postTemplate({
          ...buildViewModel(post, false),
          locked: true,
          showCommentDraft: draft !== undefined,
          offline,
          lockedCoverUrl,
          accessNote: buildAccessNote(post.access_restriction),
          accessAction,
          accessHref: accessAction
            ? `${subscriptionRoute(post.author.username)}?${new URLSearchParams({ post_id: post.id })}` : undefined,
        });
        const cover = root.querySelector<HTMLImageElement>('.post-page__cover');
        root.querySelector('.post-page__access-action')?.addEventListener('click', (event) => {
          if (offline || !navigator.onLine) {
            event.preventDefault();
          }
        });
        cover?.addEventListener('error', () => {
          if (isCurrent() && cover.isConnected) {
            cover.parentElement?.classList.remove('post-page__card-with-cover');
            cover.remove();
          }
        }, { once: true });
        bindBackLink(root);
        const like = root.querySelector<HTMLButtonElement>('.like-button');
        if (like) {
          bindLockedLike(like, post.id, post);
        }
        onPostRendered();
        return;
      }
      const showComments = post.status === 'published' && !offline;
      root.innerHTML = postTemplate({ ...buildViewModel(post, isOwner && !offline), offline, showComments });
      const body = requireElement<HTMLElement>(root, '[data-post-body]');
      body.innerHTML = sanitizeHtml(post.body, !offline);
      addPostSourceToLinks(body, post.id);
      bindBackLink(root);
      if (offline) {
        if (hasOfflineAttachments || !body.textContent?.trim()) {
          const message = document.createElement('p');
          message.className = 'post-page__attachment_unavailable';
          message.textContent = hasOfflineAttachments
            ? 'Вложения доступны после подключения к интернету'
            : 'Содержимое поста недоступно без интернета';
          body.append(message);
        }
        offlinePost = post;
        expiry.refresh();
        onPostRendered();
        return;
      }
      const unbindAttachments = bindPostAttachments(body, post.attachments ?? []);
      const withCommentSession = <T>(action: () => Promise<T>) => {
        const session = getSessionContext();
        return isCurrent() && !offline && session && session.userId === context?.userId
          ? runSessionRequest(session, action)
          : Promise.resolve(undefined);
      };
      const sendComment = (text: string, parentId?: string) => withCommentSession<ListedPostComment | undefined>(async () => {
        const author = authStore.getState().user;
        if (!author?.id || author.id !== context?.userId) {
          return undefined;
        }
        const comment = await createPostComment(post.id, { text, parent_id: parentId });
        return { ...comment, author: { ...author, id: author.id }, deleted: false, has_replies: false, replies_count: 0,
          likes_count: 0, liked_by_me: false,
          can_edit: true, can_delete: true,
        };
      });
      const commentActions: PostCommentActions = {
        recheckAccess: async (draft) => {
          const result = await withCommentSession(() => getPost(post.id)).catch((error: unknown) =>
            error instanceof ApiError && [403, 404].includes(error.status) ? error : undefined);
          if (!result || !isCurrent() || !context || !isSessionCurrent(context)) {
            return undefined;
          }
          if (!(result instanceof ApiError) && !result.locked && result.status === 'published') {
            return true;
          }
          const denied = result instanceof ApiError || result.locked ? result : new ApiError(404, 'post_not_found');
          await load({ recovery: { draft, result: denied, version: getSessionVersion() } });
          return false;
        },
        send: sendComment,
        update: (id, data) => withCommentSession(() => updatePostComment(id, data)),
        like: (id, liked) => withCommentSession(() => setPostCommentLike(id, liked)),
        remove: (id) => withCommentSession(async () => {
          await deletePostComment(id);
          return true;
        }),
      };
      const handleCommentContextError = async (error: unknown) => {
        if (!isCurrent() || version !== getSessionVersion()) {
          return;
        }
        if (!(error instanceof ApiError) || ![403, 404].includes(error.status)) {
          showCommentContextError(root, false);
          return;
        }
        const latest = await getPost(post.id).catch((failure: unknown) => {
          if (failure instanceof ApiError && [403, 404].includes(failure.status)) {
            return failure;
          }
          return error.status === 403 ? error : undefined;
        });
        if (!isCurrent() || version !== getSessionVersion()) {
          return;
        }
        if (!latest || (!(latest instanceof ApiError) && !latest.locked && latest.status === 'published')) {
          showCommentContextError(root, latest !== undefined);
          return;
        }
        const result = latest instanceof ApiError || latest.locked ? latest : new ApiError(404, 'post_not_found');
        await load({ recovery: { result, version } });
      };
      const unbindComments = showComments
        ? bindPostComments(root, post, context?.userId, commentActions, commentId && !commentScrolled ? {
          id: commentId,
          onReady: (row) => {
            if (isCurrent() && version === getSessionVersion() && !commentScrolled && row.isConnected) {
              commentScrolled = true;
              row.setAttribute('data-comment-scroll-target', '');
              row.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
            }
          },
          onError: (error) => { void handleCommentContextError(error); },
        } : undefined)
        : undefined;
      disposeBody = () => {
        unbindAttachments();
        unbindComments?.();
      };
      bindLike(root, post, beforeAction);
      if (isOwner) {
        disposeActions = bindOwnerActions(root, post, navigate, beforeAction);
      } else {
        donateDialog = bindDonate(root, post, beforeAction, () => !!context && isSessionCurrent(context));
        const currentDialog = donateDialog;
        disposeActions = () => currentDialog.destroy();
      }
      onPostRendered();
    } finally {
      if (id === request) {
        if (draft !== undefined && isCurrent() && recovery?.version === getSessionVersion()) {
          const draftField = root.querySelector<HTMLTextAreaElement>('[data-post-comment-draft]');
          if (draftField) {
            draftField.value = draft;
          }
        }
        loadingCard?.removeAttribute('aria-busy');
        busy = false;
        setRefreshNotice(needsRetry ? { pending: false } : null, retryLoad);
        if (recoverAfterLoad) {
          recoverAfterLoad = false;
          if (active && needsRetry) {
            void load();
          }
        }
      }
    }
  };

  const unsubscribe = authStore.subscribe(() => {
    if (active && (authStore.getState().status === 'unknown'
      || (renderedSession !== undefined && renderedSession !== sessionKey()))) {
      void load();
    }
  });
  const unbindRecovery = bindOfflineRecovery(() => {
    if (busy) {
      recoverAfterLoad = true;
    } else {
      void load();
    }
  }, () => active && needsRetry && !root.querySelector('dialog[open]'));
  const handleOffline = () => {
    viewRequest?.abort();
    offline = true;
    needsRetry = true;
    donateDialog?.setReadOnly(true);
    root.querySelectorAll<HTMLButtonElement>('.like-button, [data-donate], .post-page__menu button')
      .forEach((button) => { button.disabled = true; });
    const accessAction = root.querySelector('.post-page__access-action');
    if (accessAction) {
      accessAction.setAttribute('role', 'link');
      accessAction.setAttribute('aria-disabled', 'true');
      accessAction.removeAttribute('href');
    }
    setRefreshNotice({ pending: busy }, retryLoad);
    if (!busy && disposeBody) {
      void load();
    }
  };
  window.addEventListener('offline', handleOffline);
  void load({ allowView: true });

  return () => {
    active = false;
    viewRequest?.abort();
    unbindRecovery();
    expiry.destroy();
    window.removeEventListener('offline', handleOffline);
    unsubscribe();
    unbindAvatarFallback();
    disposeBody?.();
    disposeActions?.();
    setRefreshNotice(null);
  };
}
