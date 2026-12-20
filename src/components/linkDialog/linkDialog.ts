import { Modal } from '@/components/modal/modal.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { validate } from '@/modules/validation/validate.ts';
import { linkSchema } from '@/modules/validation/schemas.ts';
import { setFieldError, showErrors } from '@/modules/validation/bindForm.ts';
import { normalizeUrl } from '@/modules/sanitize/sanitize.ts';
import type { LinkInsert } from './linkDialog.types.ts';

/** Окно добавления и редактирования ссылки. */
export class LinkDialog {
  private readonly modal: Modal;
  private readonly form: HTMLFormElement;
  private readonly textInput: HTMLInputElement;
  private readonly textField: HTMLElement;
  private readonly urlInput: HTMLInputElement;
  private readonly submitButton: HTMLButtonElement;
  private readonly title: HTMLElement;
  private readonly onInput: (event: Event) => void;
  private readonly onSubmit: (event: SubmitEvent) => void;
  private readonly removeButton: HTMLButtonElement;
  private readonly onRemoveClick: () => void;
  private onInsert: LinkInsert | null = null;
  private onCancel: (() => void) | null = null;
  private onRemove: (() => void) | undefined;
  private initialText = '';
  private initialUrl = '';

  /**
   * @param dialog
   */
  constructor(private readonly dialog: HTMLDialogElement) {
    this.modal = new Modal(dialog, () => {
      const cancel = this.onCancel;
      this.onInsert = null;
      this.onCancel = null;
      this.onRemove = undefined;
      cancel?.();
    });
    this.form = requireElement<HTMLFormElement>(dialog, '.link-dialog__form');
    this.title = requireElement<HTMLElement>(dialog, '.modal__title');
    this.textInput = requireElement<HTMLInputElement>(this.form, '[name="text"]');
    this.textField = requireElement<HTMLElement>(this.form, '[data-link-text-field]');
    this.urlInput = requireElement<HTMLInputElement>(this.form, '[name="url"]');
    this.submitButton = requireElement<HTMLButtonElement>(this.form, '[type="submit"]');
    this.removeButton = requireElement<HTMLButtonElement>(this.form, '[data-link-remove]');
    this.onRemoveClick = () => {
      const remove = this.onRemove;
      this.onCancel = null;
      this.modal.close();
      remove?.();
    };
    this.removeButton.addEventListener('click', this.onRemoveClick);
    this.onInput = this.handleInput.bind(this);
    this.onSubmit = this.handleSubmit.bind(this);
    this.form.addEventListener('input', this.onInput);
    this.form.addEventListener('submit', this.onSubmit);
  }

  /**
   * Открывает окно в режиме вставки, добавления адреса или редактирования.
   * @param options
   * @param onInsert
   * @param onCancel
   */
  open({ text, href, remove }: { text?: string; href?: string; remove?: () => void },
    onInsert: LinkInsert, onCancel: () => void): void {
    this.onInsert = onInsert;
    this.onCancel = onCancel;
    this.form.reset();
    this.title.textContent = href === undefined ? 'Добавить ссылку' : 'Редактировать ссылку';
    this.submitButton.textContent = href === undefined ? 'Вставить ссылку' : 'Сохранить';
    this.onRemove = remove;
    this.removeButton.hidden = !remove;
    this.textField.hidden = text === undefined;
    this.textInput.disabled = text === undefined;
    this.textInput.value = text ?? '';
    this.urlInput.value = href ?? '';
    this.initialText = this.textInput.value;
    this.initialUrl = this.urlInput.value;
    setFieldError(this.form, 'text', null);
    setFieldError(this.form, 'url', null);
    this.updateSubmit();
    this.modal.open();
    (href === undefined && text !== undefined ? this.textInput : this.urlInput).focus();
  }

  /** Проверяет ввод, который ещё не применён к содержимому редактора. */
  hasChanges(): boolean {
    return this.dialog.open && (this.urlInput.value !== this.initialUrl
      || (!this.textInput.disabled && this.textInput.value !== this.initialText));
  }

  /** Снимает обработчики. */
  destroy(): void {
    this.form.removeEventListener('input', this.onInput);
    this.form.removeEventListener('submit', this.onSubmit);
    this.removeButton.removeEventListener('click', this.onRemoveClick);
    this.modal.destroy();
  }

  /** Кнопка активна, когда оба поля заполнены. */
  private updateSubmit(): void {
    this.submitButton.disabled = (!this.textInput.disabled && !this.textInput.value.trim()) || !this.urlInput.value.trim();
  }

  /**
   * Убирает ошибку поля при вводе.
   * @param event
   */
  private handleInput(event: Event): void {
    if (event.target instanceof HTMLInputElement) {
      setFieldError(this.form, event.target.name, null);
    }
    this.updateSubmit();
  }

  /**
   * Проверяет поля и вставляет ссылку.
   * @param event
   */
  private handleSubmit(event: SubmitEvent): void {
    event.preventDefault();
    const values = { text: this.textInput.value, url: this.urlInput.value };
    const { isValid, errors } = validate(values, this.textInput.disabled ? { url: linkSchema.url } : linkSchema);
    const href = normalizeUrl(values.url);
    if (!isValid || !href) {
      showErrors(this.form, errors);
      this.form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    const insert = this.onInsert;
    const text = values.text.trim();
    this.onCancel = null;
    this.modal.close();
    insert?.(href, text, text !== this.initialText.trim());
  }
}
