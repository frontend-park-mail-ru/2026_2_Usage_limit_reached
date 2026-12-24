import { uploadAttachment } from '@/modules/api/attachments.ts';
import { ApiError } from '@/modules/api/request.ts';
import { isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { getAttachmentUrl } from '@/utils/helpers/attachments.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { ATTACHMENT_OPTIONS, validateAttachment } from './attachmentValidation.ts';

const COVER_PREVIEW_TIMEOUT_MS = 10_000;

/** Хранит выбор обложки отдельно от вложений в тексте. */
export function bindPostCover(
  form: HTMLFormElement,
  originalUrl: string | null,
  context: SessionContext,
  signal: AbortSignal,
  onChange: () => void,
) {
  const block = requireElement(form, '[data-cover]');
  const input = requireElement<HTMLInputElement>(block, 'input[type="file"]');
  const choose = requireElement<HTMLButtonElement>(block, '[data-cover-choose]');
  const remove = requireElement<HTMLButtonElement>(block, '[data-cover-remove]');
  const other = requireElement<HTMLButtonElement>(block, '[data-cover-other]');
  let preview = requireElement<HTMLImageElement>(block, '[data-cover-preview]');
  const status = requireElement<HTMLElement>(block, '[data-cover-status]');
  const { extensions, maxMiB } = ATTACHMENT_OPTIONS.image;
  input.accept = extensions.join(',');
  let savedUrl = originalUrl;
  let url = originalUrl;
  let coverId: string | null | undefined;
  let uploading = false;
  let retryFile: File | undefined;

  const sizeError = `Выберите изображение размером до ${maxMiB} МиБ`;
  const formatError = 'Выберите изображение в формате JPEG, PNG или WebP';
  const canUpload = () => !uploading && !form.inert && !signal.aborted && isSessionCurrent(context);

  const render = () => {
    const src = url && getAttachmentUrl(url);
    if (src && preview.src !== src) {
      preview.src = src;
      preview.hidden = false;
    } else if (!src) {
      preview.removeAttribute('src');
      preview.hidden = true;
    }
    block.toggleAttribute('data-cover-existing', Boolean(url));
    const failed = status.classList.contains('post-cover__message_error');
    choose.textContent = url ? 'Заменить' : failed ? 'Повторить' : 'Добавить обложку';
    other.hidden = !retryFile;
    remove.hidden = !url;
    choose.disabled = other.disabled = remove.disabled = uploading || !isSessionCurrent(context);
  };

  const showStatus = (message: string, error = false) => {
    status.textContent = message;
    status.classList.toggle('post-cover__message_error', error);
  };

  const watchPreview = (image: HTMLImageElement) => {
    image.addEventListener('error', () => {
      if (image === preview && url) {
        image.hidden = true;
        if (!status.textContent) {
          showStatus('Не удалось открыть сохранённую обложку', true);
        }
      }
    }, { signal });
  };
  watchPreview(preview);

  choose.addEventListener('click', () => {
    if (retryFile) {
      void upload(retryFile);
    } else {
      input.click();
    }
  }, { signal });
  other.addEventListener('click', () => input.click(), { signal });
  remove.addEventListener('click', () => {
    retryFile = undefined;
    url = null;
    coverId = savedUrl ? null : undefined;
    showStatus('');
    render();
    choose.focus();
    onChange();
  }, { signal });

  async function upload(file: File): Promise<void> {
    if (!canUpload()) {
      return;
    }
    const restoreFocus = document.activeElement === choose || document.activeElement === other;
    retryFile = undefined;
    const issue = validateAttachment(file, 'image');
    if (issue) {
      showStatus(issue === 'size' ? sizeError : formatError, true);
      render();
      if (restoreFocus) {
        choose.focus();
      }
      return;
    }

    uploading = true;
    showStatus('Обложка загружается');
    render();
    onChange();
    try {
      const attachment = await runSessionRequest(context, () => uploadAttachment(file, signal));
      if (!attachment || signal.aborted || !isSessionCurrent(context)) {
        return;
      }
      const src = getAttachmentUrl(attachment.url);
      if (!src) {
        showStatus('Сервер вернул неверную ссылку на обложку. Выберите другой файл', true);
        return;
      }

      const candidate = preview.cloneNode(false) as HTMLImageElement;
      let cancelPreview!: () => void;
      const cancelled = new Promise<'timeout'>((resolve) => {
        cancelPreview = () => resolve('timeout');
      });
      signal.addEventListener('abort', cancelPreview, { once: true });
      const timeout = window.setTimeout(cancelPreview, COVER_PREVIEW_TIMEOUT_MS);
      candidate.src = src;
      const decoded = await Promise.race([candidate.decode().then(() => true, () => false), cancelled]);
      window.clearTimeout(timeout);
      signal.removeEventListener('abort', cancelPreview);
      if (decoded !== true || signal.aborted || !isSessionCurrent(context)) {
        candidate.removeAttribute('src');
        if (!signal.aborted && isSessionCurrent(context)) {
          showStatus(decoded === 'timeout' ? 'Обложка не открылась вовремя. Выберите другой файл'
            : 'Не удалось открыть изображение. Выберите другой файл', true);
        }
        return;
      }

      candidate.hidden = false;
      watchPreview(candidate);
      preview.replaceWith(candidate);
      preview = candidate;
      coverId = attachment.id;
      url = attachment.url;
      showStatus('');
    } catch (error) {
      if (!signal.aborted && isSessionCurrent(context)) {
        let message = url ? 'Не удалось заменить обложку' : 'Не удалось загрузить обложку';
        if (error instanceof ApiError) {
          if (error.status === 413) {
            message = sizeError;
          } else if (error.status === 415) {
            message = formatError;
          } else if (error.status === 400 || error.status === 422) {
            message = 'Сервер не принял изображение. Выберите другой файл';
          } else if (error.isMutationTimeout || error.isCsrfError) {
            message = error.text;
          } else if (!url && (error.status === 503 || (error.status === 0 && error.code === 'network error'))) {
            retryFile = file;
          }
        }
        showStatus(message, true);
      }
    } finally {
      uploading = false;
      if (!signal.aborted) {
        render();
        onChange();
        if (restoreFocus && document.activeElement === document.body) {
          choose.focus();
        }
      }
    }
  }

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      void upload(file);
    }
  }, { signal });
  const unsubscribe = authStore.subscribe(() => {
    if (!isSessionCurrent(context)) {
      retryFile = undefined;
      render();
    }
  });
  signal.addEventListener('abort', () => {
    retryFile = undefined;
    unsubscribe();
  }, { once: true });
  if (originalUrl && !getAttachmentUrl(originalUrl)) {
    showStatus('Не удалось открыть сохранённую обложку', true);
  }
  render();

  return {
    getCoverId: () => coverId,
    hasChanges: () => uploading || coverId !== undefined,
    isUploading: () => uploading,
    markSaved: () => {
      savedUrl = url;
      coverId = undefined;
    },
    reveal: () => block.scrollIntoView({ block: 'nearest' }),
  };
}
