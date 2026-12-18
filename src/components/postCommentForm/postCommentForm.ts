import { ApiError } from '@/modules/api/request.ts';
import type { PostComment } from '@/modules/api/posts.types.ts';
import { bindValidation, setFieldError, setFormError } from '@/modules/validation/bindForm.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import type { PostCommentActions } from '@/components/postComments/postCommentActions.types.ts';
import { COMMENT_ACCESS_CHANGED, COMMENT_EDIT_CONFLICT, COMMENT_EDIT_ERROR, COMMENT_SCHEMA, COMMENT_SEND_ERROR } from './postCommentForm.constants.ts';
import './postCommentForm.css';

export function bindPostCommentForm(
  home: HTMLElement,
  sorter: HTMLElement,
  actions: PostCommentActions,
  onPosted: (comment: PostComment, parent?: HTMLElement) => void,
) {
  const form = requireElement<HTMLFormElement>(home, '[data-post-comment-form]');
  const input = requireElement<HTMLTextAreaElement>(form, '[name="text"]');
  const button = requireElement<HTMLButtonElement>(form, '[type="submit"]');
  const context = requireElement<HTMLElement>(form, '[data-reply-context]');
  const label = requireElement(context, '[data-reply-label]');
  const cancel = requireElement<HTMLButtonElement>(context, '[data-reply-cancel]');
  let active = true;
  let parent: HTMLElement | undefined;
  let edited: HTMLElement | undefined;
  let rootDraft = '';

  const setParent = (target?: HTMLElement, commentText?: HTMLElement) => {
    if (parent === target && edited === commentText) {
      return;
    }
    rootDraft = parent ? rootDraft : input.value;
    if (edited) {
      edited.hidden = false;
    }
    parent = target;
    edited = commentText;
    (parent ?? home).append(form);
    form.toggleAttribute('data-comment-editing', !!edited);
    const [anchor, position] = edited ? [input, 'beforebegin'] as const : [label, 'afterend'] as const;
    anchor.insertAdjacentElement(position, cancel);
    button.setAttribute('aria-label', edited ? 'Сохранить комментарий' : 'Отправить комментарий');
    context.hidden = !parent;
    label.textContent = edited ? 'Редактирование комментария' : parent ? `Ответ для ${parent.dataset.commentAuthor}` : '';
    input.value = edited?.textContent ?? (parent ? '' : rootDraft);
    if (edited) {
      edited.hidden = true;
    }
    setFieldError(form, 'text', null);
    setFormError(form, null);
    input.focus();
  };
  cancel.onclick = () => setParent();

  const submit = async (text: string) => {
    if (!active || button.disabled) {
      return;
    }
    sorter.inert = cancel.disabled = button.disabled = true;
    form.setAttribute('aria-busy', 'true');
    setFormError(form, null);
    input.readOnly = !!edited;
    const fallback = edited ? COMMENT_EDIT_ERROR : COMMENT_SEND_ERROR;
    try {
      if (edited && parent) {
        const updated = await actions.update(parent.dataset.commentId ?? '', {
          text, last_updated_at: parent.dataset.commentUpdatedAt ?? '',
        });
        if (active && updated) {
          edited.textContent = updated.text;
          parent.dataset.commentUpdatedAt = updated.updated_at;
          setParent();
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
      onPosted(posted, parent);
    } catch (error) {
      if (active) {
        const apiError = error instanceof ApiError ? error : undefined;
        if (apiError?.status === 409 && apiError.code === 'access_changed') {
          setFormError(form, COMMENT_ACCESS_CHANGED);
          return;
        }
        const isDataError = apiError?.status === 400;
        const isVersionConflict = apiError?.status === 409 && apiError.code === 'version_conflict';
        const message = apiError && (isDataError || apiError.isCsrfError || apiError.isMutationTimeout)
          ? apiError.text : edited && isVersionConflict ? COMMENT_EDIT_CONFLICT : fallback;
        setFormError(form, message, isDataError ? 'data' : 'server');
      }
    } finally {
      if (active) {
        input.readOnly = false;
        sorter.inert = cancel.disabled = button.disabled = false;
        form.setAttribute('aria-busy', 'false');
      }
    }
  };

  bindValidation(form, COMMENT_SCHEMA, ({ text }) => {
    void submit(text);
  });
  return {
    reply(target: HTMLElement) {
      if (!button.disabled) {
        setParent(target);
      }
    },
    edit(target: HTMLElement) {
      if (!button.disabled) {
        setParent(target, requireElement(target, ':scope > .post-comments__comment > [data-comment-text]'));
      }
    },
    reset: () => setParent(),
    destroy: () => { active = false; },
  };
}
