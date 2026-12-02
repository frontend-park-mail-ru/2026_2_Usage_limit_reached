import { ActionMenu } from '@/components/actionMenu/actionMenu.ts';
import { ConfirmDialog } from '@/components/confirmDialog/confirmDialog.ts';
import type { RichEditor } from '@/components/richEditor/richEditor.ts';
import type { AttachmentPosition } from '@/components/richEditor/richEditor.types.ts';
import { uploadAttachment } from '@/modules/api/attachments.ts';
import type { AttachmentType, PostAttachment } from '@/modules/api/attachments.ts';
import { ApiError } from '@/modules/api/request.ts';
import { isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { bindAttachmentDeletion } from './attachmentDeletion.ts';
import { ATTACHMENT_OPTIONS, validateAttachment } from './attachmentValidation.ts';
import { showAttachmentPreview } from './attachmentPreview.ts';

/** Подключает выбор файла и хранит загруженные вложения до выхода из редактора. */
export function bindAttachments(
  form: HTMLFormElement,
  editor: RichEditor,
  context: SessionContext,
  signal: AbortSignal,
  attachments: PostAttachment[],
  onChange: () => void,
) {
  const picker = requireElement<HTMLElement>(form, '[data-attachments]');
  const add = requireElement<HTMLButtonElement>(picker, '.post-editor__attachment-add');
  const input = requireElement<HTMLInputElement>(picker, 'input[type="file"]');
  const template = requireElement<HTMLTemplateElement>(form, '[data-attachment-template]');
  const cardTemplate = requireElement<HTMLElement>(template.content, '[data-attachment]');
  const dialogElement = requireElement<HTMLDialogElement>(form, '#remove-attachment-dialog');
  const dialog = new ConfirmDialog(dialogElement);
  const description = requireElement<HTMLElement>(dialogElement, '.confirm-dialog__text');
  const cancel = requireElement<HTMLButtonElement>(dialogElement, '.confirm-dialog__button-cancel');
  description.id = 'remove-attachment-description';
  dialogElement.setAttribute('aria-describedby', description.id);
  const byId = new Map(attachments.map((attachment) => [attachment.id, attachment]));
  const abortUploads = new WeakMap<HTMLElement, () => void>();
  let restoreSelection: (() => void) | undefined;
  let position: AttachmentPosition | null = null;
  let type: AttachmentType = 'image';

  const rememberPosition = () => {
    if (add.getAttribute('aria-expanded') === 'false') {
      position = editor.getAttachmentPosition();
    }
  };
  add.addEventListener('pointerdown', rememberPosition, { signal });
  add.addEventListener('click', (event) => {
    if (event.detail === 0) {
      rememberPosition();
    }
  }, { capture: true, signal });
  const menu = new ActionMenu(picker, (action) => {
    if (Object.hasOwn(ATTACHMENT_OPTIONS, action) && isSessionCurrent(context)) {
      type = action as AttachmentType;
      input.accept = ATTACHMENT_OPTIONS[type].extensions.join(',');
      input.click();
    }
  });

  function confirmRemoval(card: HTMLElement, restore?: () => void): void {
    if (dialogElement.open) {
      return;
    }
    restoreSelection = restore;
    const name = requireElement(card, '[data-attachment-name]').textContent;
    description.textContent = `Файл „${name}“ будет убран из текста поста.`;
    if (!restore) {
      requireElement<HTMLButtonElement>(card, '.post-editor__attachment-close').focus({ preventScroll: true });
    }
    dialog.open(null, async () => {
      restoreSelection = undefined;
      dialog.close();
      abortUploads.get(card)?.();
      editor.removeAttachment(card);
      onChange();
      return null;
    });
    cancel.focus({ preventScroll: true });
  }

  dialogElement.addEventListener('close', () => {
    if (!dialogElement.open) {
      const restore = restoreSelection;
      restoreSelection = undefined;
      restore?.();
    }
  }, { signal });
  bindAttachmentDeletion(requireElement(form, '.rich-editor__content'), confirmRemoval, signal);

  function makeCard(onRemove?: () => void): HTMLElement {
    const card = cardTemplate.cloneNode(true) as HTMLElement;
    if (onRemove) {
      abortUploads.set(card, onRemove);
    }
    requireElement(card, '.post-editor__attachment-close').addEventListener('click', () => confirmRemoval(card));
    return card;
  }

  function showReady(card: HTMLElement, id: string, mount?: Parameters<typeof showAttachmentPreview>[2]): void | Promise<void> {
    const attachment = byId.get(id);
    card.dataset.attachmentId = id;
    requireElement(card, '[data-attachment-name]').textContent = attachment?.name ?? 'Вложение';
    const message = requireElement<HTMLElement>(card, '.post-editor__attachment-message');
    if (attachment) {
      return showAttachmentPreview(message, attachment, mount);
    }
    message.textContent = 'Данные о файле недоступны';
  }

  input.addEventListener('cancel', () => {
    if (!form.inert && isSessionCurrent(context)) {
      add.focus({ preventScroll: true });
    }
  }, { signal });
  input.addEventListener('change', () => {
    const selected = input.files?.[0];
    input.value = '';
    if (!selected || form.inert || !isSessionCurrent(context)) {
      return;
    }
    let pending: AbortController | undefined;
    const card = makeCard(() => pending?.abort());
    const name = requireElement<HTMLElement>(card, '[data-attachment-name]');
    const message = requireElement<HTMLElement>(card, '.post-editor__attachment-message');
    const retry = requireElement<HTMLButtonElement>(card, '.post-editor__attachment-retry');
    name.textContent = selected.name;
    const issue = validateAttachment(selected, type);
    let file = issue ? undefined : selected;

    const show = (text: string, error = false, canRetry = false) => {
      message.textContent = text;
      message.classList.toggle('post-editor__attachment-message_error', error);
      retry.hidden = !canRetry;
      if (card.isConnected) {
        onChange();
      }
    };

    async function upload(selectedFile: File | undefined): Promise<void> {
      if (!selectedFile || pending || !isSessionCurrent(context)) {
        return;
      }
      const attempt = new AbortController();
      pending = attempt;
      const uploadSignal = AbortSignal.any([signal, attempt.signal]);
      show('Загружается');
      const tracking = new AbortController();
      const updatePreview = editor.trackAttachmentPreview(card, AbortSignal.any([uploadSignal, tracking.signal]));
      try {
        const attachment = await runSessionRequest(context, () => uploadAttachment(selectedFile, uploadSignal));
        if (attachment && card.isConnected && !uploadSignal.aborted) {
          byId.set(attachment.id, attachment);
          file = undefined;
          const preview = showReady(card, attachment.id, async (media) => {
            if (media instanceof HTMLImageElement) {
              await media.decode().catch(() => {});
            }
            if (card.isConnected && !uploadSignal.aborted && isSessionCurrent(context)) {
              updatePreview(() => message.before(media));
            }
          });
          onChange();
          await preview;
        }
      } catch (error) {
        if (card.isConnected && !uploadSignal.aborted && isSessionCurrent(context)) {
          const rejected = error instanceof ApiError && (error.status === 413 || error.status === 415);
          show(rejected ? error.text : 'Не удалось загрузить файл', true, !rejected);
        }
      } finally {
        tracking.abort();
        pending = undefined;
      }
    }

    retry.addEventListener('pointerdown', (event) => {
      if (event.button === 0) {
        event.preventDefault();
      }
    });
    retry.addEventListener('click', () => {
      if (document.activeElement === retry) {
        editor.focusText();
      }
      void upload(file);
    });
    if (issue) {
      const limit = ATTACHMENT_OPTIONS[type].maxMiB;
      show(issue === 'size' ? `Файл слишком большой. Выберите файл размером до ${limit} МиБ`
        : 'Этот формат файла не подходит. Выберите другой', true);
    } else {
      show('Загружается');
    }
    editor.insertAttachment(card, position);
    if (issue) {
      onChange();
    }
    void upload(file);
  }, { signal });
  signal.addEventListener('abort', () => {
    menu.destroy();
    dialog.destroy();
  }, { once: true });

  return {
    getUnfinished: () => [...form.querySelectorAll('[data-attachment]:not([data-attachment-id])')]
      .map((card) => {
        const name = requireElement(card, '[data-attachment-name]').textContent;
        const status = requireElement(card, '.post-editor__attachment-message').textContent;
        return `«${name}» (${status})`;
      }),
    restoreCard: (id: string) => {
      const card = makeCard();
      showReady(card, id);
      return card;
    },
  };
}
