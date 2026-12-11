import { ApiError } from '@/modules/api/request.ts';
import type { PostComment } from '@/modules/api/posts.types.ts';
import { bindValidation, setFormError } from '@/modules/validation/bindForm.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { COMMENT_ACCESS_CHANGED, COMMENT_SCHEMA, COMMENT_SEND_ERROR } from './postCommentForm.constants.ts';
import './postCommentForm.css';

export function bindPostCommentForm(
  form: HTMLFormElement,
  send: (text: string) => Promise<PostComment | undefined>,
  onPosted: (comment: PostComment) => void,
): () => void {
  const input = requireElement<HTMLTextAreaElement>(form, '[name="text"]');
  const button = requireElement<HTMLButtonElement>(form, '[type="submit"]');
  let active = true;

  const submit = async (text: string) => {
    if (!active || button.disabled) {
      return;
    }
    button.disabled = true;
    form.setAttribute('aria-busy', 'true');
    setFormError(form, null);
    try {
      const posted = await send(text);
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
      onPosted(posted);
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
        button.disabled = false;
        form.setAttribute('aria-busy', 'false');
      }
    }
  };

  bindValidation(form, COMMENT_SCHEMA, ({ text }) => {
    void submit(text);
  });
  return () => {
    active = false;
  };
}
