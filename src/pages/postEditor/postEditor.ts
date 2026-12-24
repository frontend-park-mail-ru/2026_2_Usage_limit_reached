import postEditorTemplate from './postEditor.hbs';
import { requireElement } from '@/utils/helpers/dom.ts';
import { checkSession, getSessionContext, isSessionCurrent, runSessionRequest, runSessionMutation } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { createPost, getPost, updatePost } from '@/modules/api/posts.ts';
import type { Post, PostStatus } from '@/modules/api/posts.types.ts';
import { ApiError } from '@/modules/api/request.ts';
import { bindValidation } from '@/modules/validation/bindForm.ts';
import { postSchema } from '@/modules/validation/schemas.ts';
import type { FormValues } from '@/modules/validation/validation.types.ts';
import { RichEditor } from '@/components/richEditor/richEditor.ts';
import { LinkDialog } from '@/components/linkDialog/linkDialog.ts';
import { bindAttachments } from './postAttachments.ts';
import { bindPostCover } from './postCover.ts';
import { bindPostAccess } from './postAccess.ts';
import { bindPublicationEnd } from './publicationEnd.ts';
import { Modal } from '@/components/modal/modal.ts';
import { setAlert } from '@/components/alert/alert.ts';
import { showToast } from '@/components/toast/toast.ts';
import { getPostReturnPath, getUnavailableBackLink, withPostReturnPath } from '@/utils/helpers/postNavigation.ts';
import { setLeaveGuard } from '@/app/router.ts';
import { trackAppSave } from '@/app/registerServiceWorker.ts';
import { ROUTES, postEditRoute, postRoute } from '@/app/paths.ts';
import type { Navigate } from '@/app/paths.ts';
import type { RouteParams } from '@/app/router.types.ts';
import {
  AUTHOR_ONLY_ERROR,
  CHANGES_ERROR_TITLE,
  CHANGES_SAVED_MESSAGE,
  CLEAN_STATUS,
  CONFLICT_ERROR,
  DIRTY_STATUS,
  DRAFT_ERROR_TITLE,
  DRAFT_SAVED_MESSAGE,
  EDITOR_MODES,
  LOADING_MESSAGE,
  LOAD_ERROR,
  NETWORK_ERROR,
  NOT_FOUND_ERROR,
  PUBLISHED_MESSAGE,
  PUBLISH_ERROR_TITLE,
} from './postEditor.constants.ts';
import type { EditorIntent, EditorMode, EditorSnapshot } from './postEditor.types.ts';

/** Показывает скелетон создания или редактирования поста. */
export function renderPostEditor(editing = false): string {
  return postEditorTemplate({ message: LOADING_MESSAGE, loading: true, editing, saveLabel: EDITOR_MODES.create.saveLabel });
}

/**
 * Режим страницы по загруженному посту.
 * @param post
 */
function getMode(post: Post | null): EditorMode {
  if (!post) {
    return 'create';
  }
  return post.status === 'published' ? 'published' : 'draft';
}

/**
 * Данные для шаблона.
 * @param post
 */
function buildViewModel(post: Post | null) {
  const mode = getMode(post);
  const backHref = post && mode === 'published'
    ? withPostReturnPath(postRoute(post.id), getPostReturnPath(ROUTES.profile)) : ROUTES.profile;
  return {
    ...EDITOR_MODES[mode],
    isPublished: mode === 'published',
    backHref,
    backToProfile: backHref === ROUTES.profile,
    title: post?.title ?? '',
    statusText: CLEAN_STATUS[mode],
  };
}

/**
 * Статус, с которым сохраняется пост.
 * @param mode
 * @param intent
 */
function getTargetStatus(mode: EditorMode, intent: EditorIntent): PostStatus {
  return intent === 'publish' || mode === 'published' ? 'published' : 'draft';
}

/**
 * Сообщение после успешного сохранения.
 * @param status
 * @param intent
 */
function getSavedMessage(status: PostStatus, intent: EditorIntent): string {
  if (status === 'draft') {
    return DRAFT_SAVED_MESSAGE;
  }
  return intent === 'publish' ? PUBLISHED_MESSAGE : CHANGES_SAVED_MESSAGE;
}

/**
 * Заголовок плашки ошибки сохранения.
 * @param status
 * @param intent
 */
function getErrorTitle(status: PostStatus, intent: EditorIntent): string {
  if (intent === 'publish') {
    return PUBLISH_ERROR_TITLE;
  }
  return status === 'draft' ? DRAFT_ERROR_TITLE : CHANGES_ERROR_TITLE;
}

/**
 * Текст плашки по ответу backend.
 * @param err
 */
function getErrorText(err: ApiError): string {
  if (err.isCsrfError || err.isMutationTimeout) {
    return err.text;
  }
  const texts: Record<number, string> = { 403: AUTHOR_ONLY_ERROR, 404: NOT_FOUND_ERROR, 409: CONFLICT_ERROR };
  if (err.status === 400) {
    return err.text;
  }
  return texts[err.status] ?? NETWORK_ERROR;
}

function bindTitleInput(title: HTMLTextAreaElement, saveButton: HTMLButtonElement, signal: AbortSignal): () => void {
  title.style.boxSizing = 'border-box';

  const resize = () => {
    title.style.height = 'auto';
    title.style.height = `${title.scrollHeight}px`;
  };

  const update = () => {
    if (title.value.includes('\n')) {
      const { selectionStart, selectionEnd, selectionDirection } = title;
      title.value = title.value.replaceAll('\n', ' ');
      title.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
    }
    resize();
  };

  title.addEventListener('input', update, { signal });
  title.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      if (!event.repeat) {
        saveButton.click();
      }
    }
  }, { signal });
  title.addEventListener('beforeinput', (event) => {
    if (event instanceof InputEvent && event.cancelable && !event.isComposing
      && (event.inputType === 'insertLineBreak' || event.inputType === 'insertParagraph')) {
      event.preventDefault();
      saveButton.click();
    }
  }, { signal });

  window.addEventListener('resize', resize, { signal });
  update();
  void document.fonts.ready.then(() => {
    if (!signal.aborted) {
      resize();
    }
  });
  return resize;
}

function bindPublishSettings(
  root: HTMLElement, saveButton: HTMLButtonElement, resizeTitle: () => void, signal: AbortSignal,
) {
  const page = requireElement<HTMLElement>(root, '.post-editor_form');
  const heading = requireElement<HTMLHeadingElement>(page, '#post-editor-heading');
  const editorHeading = heading.textContent;
  const content = requireElement<HTMLElement>(page, '[data-editor-content]');
  const settings = requireElement<HTMLElement>(page, '[data-editor-settings]');
  const exit = requireElement<HTMLElement>(page, '[data-editor-exit]');
  const back = requireElement<HTMLElement>(page, '[data-editor-settings-back]');
  const next = requireElement<HTMLElement>(page, '[data-editor-settings-next]');
  const publish = page.querySelector<HTMLButtonElement>('[data-intent="publish"]');
  const mobile = window.matchMedia('(max-width: 1024px)');
  let settingsOpen = false;

  const setHidden = (element: HTMLElement, hidden: boolean) => {
    element.hidden = hidden;
    element.style.display = hidden ? 'none' : '';
  };

  const showStep = (showSettings: boolean, focus = true) => {
    const open = mobile.matches && showSettings;
    const changed = open !== settingsOpen;
    settingsOpen = open;
    page.dataset.editorStep = open ? 'settings' : 'content';
    heading.textContent = open ? 'Настройки поста' : editorHeading;
    setHidden(content, open);
    setHidden(settings, mobile.matches && !open);
    setHidden(exit, open);
    setHidden(back, !open);
    setHidden(next, !mobile.matches || open);
    if (publish) {
      setHidden(saveButton, open);
      setHidden(publish, mobile.matches && !open);
    }
    if (!open) {
      resizeTitle();
    }
    if (focus && changed) {
      heading.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    return changed;
  };

  back.addEventListener('click', () => showStep(false), { signal });
  next.addEventListener('click', () => showStep(true), { signal });
  mobile.addEventListener('change', () => {
    const focused = document.activeElement;
    showStep(false, false);
    if (focused instanceof HTMLElement && page.contains(focused) && !focused.getClientRects().length) {
      heading.focus();
    }
  }, { signal });
  showStep(false, false);

  const focusInvalid = () => {
    const invalid = content.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!settingsOpen || !invalid) {
      return;
    }
    showStep(false);
    const field = invalid instanceof HTMLInputElement && invalid.type === 'hidden'
      ? content.querySelector<HTMLElement>('.rich-editor__content') : invalid;
    field?.focus();
  };

  return { showEditor: () => showStep(false), showSettings: () => showStep(true), focusInvalid };
}

/**
 * Подключает форму, кнопки сохранения и окно ухода.
 * @param root
 * @param loaded
 * @param navigate
 * @param context
 * @param pageSignal
 */
function bindEditor(root: HTMLElement, loaded: Post | null, navigate: Navigate, context: SessionContext, pageSignal: AbortSignal): void {
  const binding = new AbortController();
  const signal = AbortSignal.any([pageSignal, binding.signal]);
  const form = requireElement<HTMLFormElement>(root, '#post-editor-form');
  const titleInput = requireElement<HTMLTextAreaElement>(form, '[name="title"]');
  const statusLine = requireElement<HTMLElement>(form, '[data-editor-status]');
  const alert = requireElement<HTMLElement>(form, '[data-alert]');
  const refreshPost = requireElement<HTMLButtonElement>(form, '[data-refresh-post]');
  const attachmentsAlert = requireElement<HTMLElement>(form, '.post-editor__attachments-alert');
  const buttons = [...root.querySelectorAll<HTMLButtonElement>('[data-intent]')];
  const stepButtons = root.querySelectorAll<HTMLButtonElement>('[data-editor-settings-back] button, [data-editor-settings-next] button');
  const saveButton = requireElement<HTMLButtonElement>(root, '[data-intent="save"]');
  const resizeTitle = bindTitleInput(titleInput, saveButton, signal);
  const publishSettings = bindPublishSettings(root, saveButton, resizeTitle, signal);
  const toTop = requireElement<HTMLButtonElement>(root, '[data-editor-to-top]');
  const heading = requireElement<HTMLElement>(root, '#post-editor-heading');
  const editorRoot = requireElement<HTMLElement>(form, '.rich-editor');
  const controls = requireElement<HTMLElement>(editorRoot, '.rich-editor__controls');
  const viewport = window.visualViewport;
  const updateToTop = () => {
    const height = viewport?.height ?? window.innerHeight;
    const stickyTop = parseFloat(getComputedStyle(controls).top) || 0;
    toTop.hidden = editorRoot.getBoundingClientRect().top >= stickyTop || height < window.innerHeight * 0.75;
  };
  window.addEventListener('scroll', updateToTop, { passive: true, signal });
  window.addEventListener('resize', updateToTop, { signal });
  viewport?.addEventListener('resize', updateToTop, { signal });
  toTop.addEventListener('click', () => {
    heading.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
    updateToTop();
  }, { signal });
  updateToTop();
  const linkDialog = new LinkDialog(requireElement<HTMLDialogElement>(root, '.link-dialog'));
  const editor = new RichEditor(editorRoot, linkDialog, requireElement(root, '.post-editor__actions'));
  const cover = bindPostCover(form, loaded?.cover_url ?? null, context, signal, () => updateStatus());
  const access = bindPostAccess(form, loaded, context, signal);
  const publicationEnd = bindPublicationEnd(form, loaded?.publication_ends_at ?? null, signal);
  const showAttachmentErrors = (): boolean => {
    const unfinished = getUnfinished();
    setAlert(attachmentsAlert, unfinished.length
      ? `Дождитесь загрузки или уберите файлы с ошибкой. ${unfinished.join(', ')}` : null);
    return unfinished.length > 0;
  };
  const refreshAttachmentErrors = () => {
    if (!attachmentsAlert.hidden) {
      showAttachmentErrors();
    }
  };
  const { getUnfinished, restoreCard } = bindAttachments(form, editor, context, signal, loaded?.attachments ?? [], () => {
    refreshAttachmentErrors();
    updateStatus();
  });
  form.addEventListener('input', refreshAttachmentErrors, { signal });
  form.addEventListener('submit', (event) => {
    const hasAttachmentErrors = showAttachmentErrors();
    if (hasAttachmentErrors || cover.isUploading()) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (hasAttachmentErrors) {
        publishSettings.showEditor();
        attachmentsAlert.scrollIntoView({ block: 'nearest' });
      } else {
        publishSettings.showSettings();
        cover.reveal();
      }
    }
  }, { capture: true, signal });
  signal.addEventListener('abort', () => editor.destroy(), { once: true });
  const mode = getMode(loaded);
  const returnTo = loaded ? getPostReturnPath(ROUTES.profile) : ROUTES.profile;
  let post = loaded;
  let intent: EditorIntent = 'save';
  let leave: (() => void) | null = null;
  let isSaving = false;

  editor.setValue(loaded?.body ?? '', restoreCard);
  let saved: EditorSnapshot = { title: titleInput.value, body: editor.getHtml() };

  const leaveModal = new Modal(requireElement<HTMLDialogElement>(root, '.post-editor__leave'), () => {
    leave = null;
  });

  const isDirty = () => titleInput.value !== saved.title || editor.getHtml() !== saved.body
    || getUnfinished().length > 0 || cover.hasChanges() || access.getChange() !== undefined
    || access.hasScheduleChanges() || publicationEnd.hasChanges();

  const updateStatus = () => {
    statusLine.textContent = isDirty() ? DIRTY_STATUS : CLEAN_STATUS[mode];
  };

  const setBusy = (busy: boolean) => {
    trackAppSave(busy);
    isSaving = busy;
    form.inert = busy;
    const disabled = busy || !isSessionCurrent(context);
    for (const button of stepButtons) {
      button.disabled = disabled;
    }
    for (const button of buttons) {
      button.disabled = disabled || !refreshPost.hidden;
    }
  };

  const submit = async (values: FormValues) => {
    if (!refreshPost.hidden) {
      alert.scrollIntoView({ block: 'nearest' });
      return;
    }
    if (isSaving || !isSessionCurrent(context)) {
      return;
    }
    const invalidSettings = () => !publicationEnd.validate() || access.needsSelection() || access.finishStageBeforeSaving();
    if (invalidSettings()) {
      if (publishSettings.showSettings()) {
        invalidSettings();
      }
      return;
    }
    const end = publicationEnd.getChange();
    const effectiveEnd = end === undefined ? publicationEnd.getSavedEnd() : end;
    if (access.needsScheduleFix(effectiveEnd)) {
      if (publishSettings.showSettings()) {
        access.needsScheduleFix(effectiveEnd);
      }
      return;
    }
    const snapshot: EditorSnapshot = { title: titleInput.value, body: editor.getHtml() };
    const status = getTargetStatus(mode, intent);
    const action = intent;
    const afterSave = leave;
    leave = null;
    setBusy(true);
    setAlert(alert, null);
    const coverId = cover.getCoverId();
    const tierId = access.getChange();
    const schedule = access.scheduleChange();
    const data = {
      title: values.title.trim(), body: values.body, status,
      ...(coverId === undefined ? {} : { cover_id: coverId }),
      ...(tierId === undefined ? {} : { min_tier_id: tierId }),
      ...(schedule === undefined ? {} : { access_schedule: schedule }),
      ...(end === undefined ? {} : { publication_ends_at: end }),
    };
    try {
      const save = async () => {
        if (post) {
          await updatePost(post.id, { ...data, last_updated_at: post.updated_at });
          return post.id;
        }
        return (await createPost(data)).id;
      };
      const id = status === 'published'
        ? await runSessionMutation(context, save)
        : await runSessionRequest(context, save);
      if (!form.isConnected || !id) {
        return;
      }
      saved = snapshot;
      cover.markSaved();
      access.markSaved();
      publicationEnd.markSaved(end);
      showToast(getSavedMessage(status, action));
      if (afterSave) {
        afterSave();
      } else if (status === 'published') {
        navigate(withPostReturnPath(postRoute(id), returnTo));
      } else if (!post) {
        navigate(withPostReturnPath(postEditRoute(id), returnTo), { replace: true });
      } else {
        updateStatus();
        post = await getPost(id).catch(() => post);
      }
    } catch (err) {
      if (!form.isConnected || (!isSessionCurrent(context) && !(err instanceof ApiError && err.isMutationResponseTimeout))) {
        return;
      }
      if (!(err instanceof ApiError)) {
        throw err;
      }
      if (err.isUnauthorized) {
        return;
      }
      if (err.status === 400 && err.code === 'invalid_publication_end') {
        publishSettings.showSettings();
        publicationEnd.showError('Проверьте дату и время завершения или уберите дату');
        return;
      }
      if (err.status === 400 && err.code === 'invalid_access_schedule') {
        publishSettings.showSettings();
        access.rejectSchedule(false);
        return;
      }
      if ((tierId || schedule) && ((err.status === 400 && err.code === 'invalid_min_tier')
        || (err.status === 409 && err.code === 'post_tier_archived'))) {
        publishSettings.showSettings();
        if (schedule) {
          access.rejectSchedule(true);
        } else if (tierId) {
          access.rejectTier(tierId);
        }
        return;
      }
      if (post && err.status === 409 && !err.isCsrfError && !err.isMutationTimeout && err.code !== 'post_tier_archived') {
        refreshPost.hidden = false;
      }
      setAlert(alert, getErrorText(err), getErrorTitle(status, action));
      alert.scrollIntoView({ block: 'nearest' });
    } finally {
      setBusy(false);
    }
  };

  refreshPost.addEventListener('click', async () => {
    if (!post || isSaving || !isSessionCurrent(context)) {
      return;
    }
    const { id } = post;
    setBusy(true);
    try {
      const fresh = await runSessionRequest(context, () => getPost(id));
      if (!signal.aborted && fresh?.author.id === context.userId) {
        binding.abort();
        root.innerHTML = postEditorTemplate(buildViewModel(fresh));
        bindEditor(root, fresh, navigate, context, pageSignal);
      }
    } catch {
      if (!signal.aborted && isSessionCurrent(context)) {
        setAlert(alert, 'Попробуйте ещё раз. После обновления несохранённые изменения будут потеряны', 'Не удалось обновить пост');
      }
    } finally {
      setBusy(false);
    }
  }, { signal });

  for (const button of buttons) {
    button.addEventListener('click', () => {
      intent = button.dataset.intent === 'publish' ? 'publish' : 'save';
    });
  }
  form.addEventListener('input', updateStatus);
  bindValidation(form, postSchema, (values) => {
    void submit(values);
  });
  form.addEventListener('submit', publishSettings.focusInvalid, { signal });

  requireElement(root, '[data-leave="save"]').addEventListener('click', () => {
    const go = leave;
    leaveModal.close();
    leave = go;
    intent = 'save';
    form.requestSubmit();
    if (!isSaving) {
      leave = null;
    }
  });
  requireElement(root, '[data-leave="discard"]').addEventListener('click', () => {
    const go = leave;
    leaveModal.close();
    go?.();
  });

  setLeaveGuard({
    hasChanges: isDirty,
    hasPendingInput: () => linkDialog.hasChanges(),
    confirm: (go) => {
      leave = go;
      leaveModal.open();
    },
  });
}

/**
 * Загружает пост для правки или открывает пустую форму.
 * @param root
 * @param navigate
 * @param params
 */
export function initPostEditor(root: HTMLElement, navigate: Navigate, params: RouteParams): () => void {
  const lifecycle = new AbortController();
  void loadEditor(root, navigate, params, lifecycle.signal);
  return () => lifecycle.abort();
}

async function loadEditor(root: HTMLElement, navigate: Navigate, params: RouteParams, signal: AbortSignal): Promise<void> {
  const loadingPage = root.firstElementChild;
  let post: Post | null = null;
  let context: SessionContext | undefined;
  try {
    const profile = await checkSession();
    if (!profile) {
      return;
    }
    context = getSessionContext();
    if (params.id) {
      post = await getPost(params.id);
    }
  } catch (err) {
    if (signal.aborted || root.firstElementChild !== loadingPage || (context && !isSessionCurrent(context))
      || (err instanceof ApiError && err.isUnauthorized)) {
      return;
    }
    if (context && params.id && err instanceof ApiError && [400, 403, 404].includes(err.status)) {
      root.innerHTML = postEditorTemplate({ unavailable: true, restricted: err.status === 403, back: getUnavailableBackLink() });
      return;
    }
    const message = err instanceof ApiError && err.status === 0 ? err.text : LOAD_ERROR;
    root.innerHTML = postEditorTemplate({ message, isError: true });
    return;
  }
  if (signal.aborted || root.firstElementChild !== loadingPage) {
    return;
  }
  if (!context || !isSessionCurrent(context)) {
    return;
  }
  if (post && post.author.id !== context.userId) {
    root.innerHTML = postEditorTemplate({ unavailable: true, restricted: true, back: getUnavailableBackLink() });
    return;
  }
  root.innerHTML = postEditorTemplate(buildViewModel(post));
  bindEditor(root, post, navigate, context, signal);
}
