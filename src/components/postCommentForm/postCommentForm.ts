import { ApiError } from '@/modules/api/request.ts';
import type { PostComment } from '@/modules/api/posts.types.ts';
import { bindValidation, setFieldError, setFormError } from '@/modules/validation/bindForm.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { COMMENT_ACCESS_CHANGED, COMMENT_SCHEMA, COMMENT_SEND_ERROR } from './postCommentForm.constants.ts';
import './postCommentForm.css';

export function bindPostCommentForm(
  home: HTMLElement,
  sorter: HTMLElement,
  send: (text: string, parentId?: string) => Promise<PostComment | undefined>,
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
  let rootDraft = '';

  const setParent = (target?: HTMLElement) => {
    if (parent === target) {
      return;
    }
    rootDraft = parent ? rootDraft : input.value;
    parent = target;
    (parent ?? home).append(form);
    context.hidden = !parent;
    label.textContent = parent ? `Ответ для ${parent.dataset.commentAuthor}` : '';
    input.value = parent ? '' : rootDraft;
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
    try {
      const posted = await send(text, parent?.dataset.commentId);
      if (!active) {
        return;
      }
      if (!posted) {
        setFormError(form, COMMENT_SEND_ERROR);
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
        const message = apiError && (isDataError || apiError.isCsrfError || apiError.isMutationTimeout)
          ? apiError.text : COMMENT_SEND_ERROR;
        setFormError(form, message, isDataError ? 'data' : 'server');
      }
    } finally {
      if (active) {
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
    reset: setParent,
    destroy: () => { active = false; },
  };
}
