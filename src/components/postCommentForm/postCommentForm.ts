import { ApiError } from '@/modules/api/request.ts';
import type { PostComment } from '@/modules/api/posts.types.ts';
import { bindValidation, setFormError } from '@/modules/validation/bindForm.ts';
import { validate } from '@/modules/validation/validate.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import type { PostCommentActions } from '@/components/postComments/postCommentActions.types.ts';
import { COMMENT_ACCESS_CHANGED, COMMENT_ACCESS_CHECK_FAILED, COMMENT_EDIT_CONFLICT, COMMENT_EDIT_ERROR, COMMENT_PARENT_DELETED, COMMENT_REPLY_ERROR, COMMENT_SCHEMA, COMMENT_SEND_ERROR } from './postCommentForm.constants.ts';
import './postCommentForm.css';

function bindPostCommentForm(
  form: HTMLFormElement,
  sorter: HTMLElement,
  actions: PostCommentActions,
  onPosted: (comment: PostComment, parent?: HTMLElement) => void,
  onParentDeleted: (parent: HTMLElement, draft: string) => void,
  instanceId: number,
  initialParent?: HTMLElement,
  editing = false,
  onClose?: () => void,
) {
  const input = requireElement<HTMLTextAreaElement>(form, '[name="text"]');
  const button = requireElement<HTMLButtonElement>(form, '[type="submit"]');
  const cancel = requireElement<HTMLButtonElement>(form, '[data-reply-cancel]');
  const viewport = window.matchMedia('(max-width: 720px)');
  let active = true;
  let parent = initialParent;
  let edited: HTMLElement | undefined;
  const editingVersion = initialParent?.dataset.commentUpdatedAt ?? '';
  const updateAvailability = () => {
    button.disabled = form.getAttribute('aria-busy') === 'true'
      || !validate({ text: input.value }, COMMENT_SCHEMA).isValid;
  };
  const updateReplyPlaceholder = () => {
    input.placeholder = viewport.matches ? 'Ответить' : 'Написать ответ';
  };

  const attach = (row: HTMLElement) => {
    if (form.isConnected && parent === row) {
      return;
    }
    const content = row.querySelector(':scope > .post-comments__comment');
    if (!content) {
      return;
    }
    if (editing) {
      const text = requireElement<HTMLElement>(content, '[data-comment-text]');
      edited = text;
      text.hidden = true;
      text.before(form);
    } else {
      content.after(form);
    }
    parent = row;
  };

  const destroy = () => {
    active = false;
    viewport.removeEventListener('change', updateReplyPlaceholder);
    if (edited) {
      edited.hidden = false;
    }
    form.remove();
  };
  const close = () => {
    destroy();
    onClose?.();
  };
  if (initialParent) {
    attach(initialParent);
    const errors = [...form.querySelectorAll<HTMLElement>('[data-error-for], [data-form-error]')];
    errors.forEach((element, index) => {
      element.id = `post-comment-${instanceId}-error-${index}`;
    });
    input.setAttribute('aria-describedby', errors.map(({ id }) => id).join(' '));
    cancel.hidden = false;
    form.toggleAttribute('data-comment-editing', editing);
    if (editing) {
      cancel.setAttribute('aria-label', 'Отменить редактирование');
      input.setAttribute('aria-label', 'Редактировать комментарий');
      button.setAttribute('aria-label', 'Сохранить комментарий');
      input.value = edited?.textContent ?? '';
    } else {
      input.setAttribute('aria-label', `Ответ для ${initialParent.dataset.commentAuthor}`);
      button.setAttribute('aria-label', 'Отправить ответ');
      updateReplyPlaceholder();
      viewport.addEventListener('change', updateReplyPlaceholder);
    }
  }
  cancel.onclick = close;
  input.addEventListener('input', updateAvailability);
  updateAvailability();

  const submit = async (text: string) => {
    if (!active || button.disabled || sorter.inert) {
      return;
    }
    sorter.inert = cancel.disabled = button.disabled = true;
    form.setAttribute('aria-busy', 'true');
    setFormError(form, null);
    input.readOnly = !!edited;
    const fallback = edited ? COMMENT_EDIT_ERROR : parent ? COMMENT_REPLY_ERROR : COMMENT_SEND_ERROR;
    try {
      if (edited && parent) {
        const updated = await actions.update(parent.dataset.commentId ?? '', {
          text, last_updated_at: editingVersion,
        });
        if (active && updated) {
          edited.textContent = updated.text;
          parent.dataset.commentUpdatedAt = updated.updated_at;
          close();
        } else if (active) {
          setFormError(form, fallback);
        }
        return;
      }
      const posted = await actions.send(text, parent?.dataset.commentId);
      if (!active) {
        return;
      }
      if (!posted) {
        setFormError(form, fallback);
        return;
      }
      if (input.value === text) {
        input.value = '';
      }
      if (parent) {
        close();
      }
      onPosted(posted, parent);
    } catch (error) {
      if (active) {
        const apiError = error instanceof ApiError ? error : undefined;
        if (parent && !edited && apiError?.status === 409 && apiError.code === COMMENT_PARENT_DELETED) {
          const draft = input.value;
          close();
          onParentDeleted(parent, draft);
          return;
        }
        if (apiError?.status === 409 && apiError.code === 'access_changed') {
          const draft = input.value;
          input.readOnly = true;
          const accessConfirmed = await actions.recheckAccess(draft);
          if (active) {
            setFormError(form, accessConfirmed ? COMMENT_ACCESS_CHANGED : COMMENT_ACCESS_CHECK_FAILED);
          }
          return;
        }
        const isDataError = apiError?.status === 400;
        const isVersionConflict = apiError?.status === 409 && apiError.code === 'version_conflict';
        const message = apiError && (isDataError || apiError.isCsrfError || apiError.isMutationTimeout)
          ? apiError.text : edited && isVersionConflict ? COMMENT_EDIT_CONFLICT : fallback;
        setFormError(form, message, isDataError ? 'data' : 'server');
      }
    } finally {
      sorter.inert = false;
      if (active) {
        input.readOnly = false;
        cancel.disabled = false;
        form.setAttribute('aria-busy', 'false');
        updateAvailability();
      }
    }
  };

  bindValidation(form, COMMENT_SCHEMA, ({ text }) => {
    void submit(text);
  });
  return { attach, focus: () => input.focus(), destroy };
}

export function bindPostCommentForms(
  home: HTMLElement,
  sorter: HTMLElement,
  actions: PostCommentActions,
  onPosted: (comment: PostComment, parent?: HTMLElement) => void,
  onParentDeleted: (parent: HTMLElement, draft: string) => void,
) {
  const mainElement = requireElement<HTMLFormElement>(home, '[data-post-comment-form]');
  const template = mainElement.cloneNode(true) as HTMLFormElement;
  let nextId = 0;
  const main = bindPostCommentForm(mainElement, sorter, actions, onPosted, onParentDeleted, nextId++);
  const drafts = new Map<string, ReturnType<typeof bindPostCommentForm>>();

  const open = (row: HTMLElement, editing: boolean) => {
    const key = `${editing ? 'edit' : 'reply'}:${row.dataset.commentId}`;
    const existing = drafts.get(key);
    if (existing) {
      existing.focus();
      return;
    }
    const form = template.cloneNode(true) as HTMLFormElement;
    const draft = bindPostCommentForm(form, sorter, actions, onPosted, onParentDeleted, nextId++, row, editing, () => {
      drafts.delete(key);
    });
    drafts.set(key, draft);
    draft.focus();
  };

  return {
    reply: (row: HTMLElement) => open(row, false),
    edit: (row: HTMLElement) => open(row, true),
    restore(list: Element) {
      for (const row of list.querySelectorAll<HTMLElement>(':scope > [data-comment-id]:not([data-comment-deleted="true"])')) {
        drafts.get(`reply:${row.dataset.commentId}`)?.attach(row);
        drafts.get(`edit:${row.dataset.commentId}`)?.attach(row);
      }
    },
    destroy() {
      main.destroy();
      drafts.forEach((draft) => draft.destroy());
      drafts.clear();
    },
  };
}
