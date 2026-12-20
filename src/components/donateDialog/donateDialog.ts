import { Modal } from '@/components/modal/modal.ts';
import { setAlert } from '@/components/alert/alert.ts';
import { showToast } from '@/components/toast/toast.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { ROUTES } from '@/app/paths.ts';
import type { RoutePath } from '@/app/paths.ts';
import { openPayment } from '@/modules/payment/paymentFlow.ts';
import type { DonationInput } from '@/modules/api/donations.types.ts';
import type { PendingPayment } from '@/modules/payment/paymentFlow.types.ts';
import { createUuid } from '@/utils/helpers/uuid.ts';
import { formatMoney, parseMoneyMinor } from '@/utils/helpers/money.ts';
import { validate } from '@/modules/validation/validate.ts';
import { donationSchema } from '@/modules/validation/schemas.ts';
import { setFieldError } from '@/modules/validation/bindForm.ts';
import { sendDonation } from '@/modules/api/donations.ts';
import { ApiError } from '@/modules/api/request.ts';
import type { PostAuthor } from '@/modules/api/posts.types.ts';
import { AVATAR_PLACEHOLDER } from '@/modules/profile/profile.constants.ts';
import { bindAvatarFallback } from '@/modules/profile/avatarFallback.ts';
import { getSessionContext, isSessionCurrent } from '@/modules/auth/auth.actions.ts';
import { authStore } from '@/modules/auth/auth.store.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import {
  DONATION_FEE_PERCENT,
  DONATE_ERROR,
  DONATE_ERROR_TITLE,
  DONATE_CONFLICT_TITLE,
  DONATE_ERROR_MESSAGES,
  DONATE_POST_ERROR,
  DONATE_TITLES,
  PAYMENT_FAILED_ERROR,
  SENDING_LABEL,
  SENT_MESSAGE,
} from './donateDialog.constants.ts';
import type { DonateStep } from './donateDialog.types.ts';
import { readPendingDonation, writePendingDonation } from './donateDialog.pending.ts';

/** Окно пожертвования: форма, подтверждение и успех. */
export class DonateDialog {
  private readonly dialog: HTMLDialogElement;
  private readonly modal: Modal;
  private readonly title: HTMLElement;
  private readonly form: HTMLFormElement;
  private readonly amountInput: HTMLInputElement;
  private readonly messageInput: HTMLTextAreaElement;
  private readonly anonymousInput: HTMLInputElement;
  private readonly error: HTMLElement;
  private readonly backButton: HTMLButtonElement;
  private readonly sendButton: HTMLButtonElement;
  private readonly continueButton: HTMLButtonElement;
  private readonly onClick: (event: MouseEvent) => void;
  private readonly onInput: () => void;
  private readonly onSubmit: (event: SubmitEvent) => void;
  private readonly isSessionValid: () => boolean;
  private readonly unbindAvatarFallback: () => void;
  private recipient: { author: PostAuthor; postId: string | null } | null = null;
  private pending: PendingPayment<DonationInput> | null = null;
  private returnPath: RoutePath = ROUTES.feed;
  private returnLabel = '';
  private sendLabel = '';
  private hasSubmitted = false;
  private isSending = false;
  private needsCheck = false;
  private context: SessionContext | undefined;
  private readonly unsubscribeAuth: () => void;
  private destroyed = false;
  private readOnly = false;

  /**
   * @param dialog
   * @param isSessionValid
   */
  constructor(dialog: HTMLDialogElement, isSessionValid: () => boolean = () => true) {
    this.dialog = dialog;
    this.unbindAvatarFallback = bindAvatarFallback(dialog);
    this.isSessionValid = isSessionValid;
    this.modal = new Modal(dialog, () => {}, () => !this.isSending);
    this.title = requireElement<HTMLElement>(dialog, '.modal__title');
    this.form = requireElement<HTMLFormElement>(dialog, '.donate-dialog__form');
    this.amountInput = requireElement<HTMLInputElement>(this.form, '[name="amount"]');
    this.messageInput = requireElement<HTMLTextAreaElement>(this.form, '[name="message"]');
    this.anonymousInput = requireElement<HTMLInputElement>(this.form, '[name="anonymous"]');
    this.error = requireElement<HTMLElement>(dialog, '.donate-dialog__error');
    this.backButton = requireElement<HTMLButtonElement>(dialog, '[data-donate-back]');
    this.sendButton = requireElement<HTMLButtonElement>(dialog, '[data-donate-send]');
    this.continueButton = requireElement<HTMLButtonElement>(this.form, '[data-donate-continue]');
    this.onClick = this.handleClick.bind(this);
    this.onInput = this.handleInput.bind(this);
    this.onSubmit = this.handleSubmit.bind(this);
    dialog.addEventListener('click', this.onClick);
    this.form.addEventListener('input', this.onInput);
    this.form.addEventListener('submit', this.onSubmit);
    this.unsubscribeAuth = authStore.subscribe(() => {
      if (this.context && !isSessionCurrent(this.context)) {
        this.context = undefined;
        this.recipient = null;
        this.resetForm();
        this.modal.close();
      }
    });
  }

  /**
   * Открывает форму, сохраняя ввод для того же автора, источника и сессии.
   * @param author
   * @param postId
   * @param returnPath
   * @param returnLabel
   */
  open(author: PostAuthor, postId: string | null, returnPath: RoutePath, returnLabel: string): void {
    const context = getSessionContext();
    if (!context || this.isSending || this.destroyed) {
      return;
    }
    if (this.recipient?.author.id !== author.id || this.recipient.postId !== postId || this.context !== context) {
      this.resetForm();
    }
    this.context = context;
    this.recipient = { author, postId };
    this.returnPath = returnPath;
    this.returnLabel = returnLabel;
    this.pending = readPendingDonation(context.userId, author.id) ?? this.pending;
    if (this.pending) {
      const { body, conflicted } = this.pending;
      this.amountInput.value = String(body.amount_minor / 100);
      this.messageInput.value = body.message ?? '';
      this.anonymousInput.checked = body.is_anonymous;
      this.needsCheck = conflicted === true;
    }
    setFieldError(this.form, 'amount', null);
    setFieldError(this.form, 'message', null);
    setAlert(this.error, this.needsCheck ? DONATE_ERROR_MESSAGES[409] : null,
      this.needsCheck ? DONATE_CONFLICT_TITLE : DONATE_ERROR_TITLE);
    this.setSending(false);
    this.fillAuthor(author);
    this.updatePresets();
    this.modal.open();
    this.showStep('form');
  }

  /** Блокирует отправку без потери введённого сообщения. */
  setReadOnly(readOnly: boolean): void {
    this.readOnly = readOnly;
    this.setSending(this.isSending);
  }

  /** Снимает обработчики. */
  destroy(): void {
    this.destroyed = true;
    this.context = undefined;
    this.recipient = null;
    this.resetForm();
    this.unsubscribeAuth();
    this.unbindAvatarFallback();
    this.dialog.removeEventListener('click', this.onClick);
    this.form.removeEventListener('input', this.onInput);
    this.form.removeEventListener('submit', this.onSubmit);
    this.modal.destroy();
  }

  /** Очищает ввод после успеха, смены получателя, источника или сессии. */
  private resetForm(): void {
    this.needsCheck = false;
    this.pending = null;
    this.hasSubmitted = false;
    this.form.reset();
  }

  /** Значения формы без пробелов по краям. */
  private values() {
    return { amount: this.amountInput.value.trim(), message: this.messageInput.value.trim() };
  }

  /**
   * Подставляет аватар и имена автора во все шаги.
   * @param author
   */
  private fillAuthor(author: PostAuthor): void {
    this.dialog.querySelectorAll<HTMLImageElement>('[data-donate-avatar]').forEach((avatar) => {
      avatar.src = author.avatar_url || AVATAR_PLACEHOLDER;
    });
    this.dialog.querySelectorAll('[data-donate-name]').forEach((name) => {
      name.textContent = author.nickname;
    });
    this.dialog.querySelectorAll('[data-donate-username]').forEach((username) => {
      username.textContent = `@${author.username}`;
    });
  }

  /**
   * Показывает один шаг и ставит на него фокус.
   * @param step
   */
  private showStep(step: DonateStep): void {
    this.dialog.querySelectorAll<HTMLElement>('[data-donate-step]').forEach((element) => {
      element.hidden = element.dataset.donateStep !== step;
    });
    this.title.textContent = DONATE_TITLES[step];
    const focus = this.needsCheck ? '[data-donate-check]' : `[data-donate-step="${step}"] [data-donate-focus]`;
    requireElement<HTMLElement>(this.dialog, focus).focus();
  }

  /** Подсвечивает кнопку суммы, равной введённой. */
  private updatePresets(): void {
    this.dialog.querySelectorAll<HTMLButtonElement>('[data-amount]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.amount === this.amountInput.value.trim()));
    });
  }

  /**
   * Показывает ошибки полей и возвращает, верна ли форма.
   */
  private checkForm(): boolean {
    const { isValid, errors } = validate(this.values(), donationSchema);
    for (const name of Object.keys(donationSchema)) {
      setFieldError(this.form, name, errors[name] ?? null);
    }
    return isValid;
  }

  /**
   * Обрабатывает кнопки сумм, «Назад» и «Отправить».
   * @param event
   */
  private handleClick(event: MouseEvent): void {
    if (!(event.target instanceof Element) || this.needsCheck || this.isSending) {
      return;
    }
    const preset = event.target.closest<HTMLButtonElement>('[data-amount]');
    if (preset) {
      this.amountInput.value = preset.dataset.amount ?? '';
      this.handleInput();
    } else if (event.target.closest('[data-donate-back]')) {
      this.showStep('form');
    } else if (event.target.closest('[data-donate-send]')) {
      void this.send();
    }
  }

  private handleInput(): void {
    if (this.needsCheck || this.isSending) {
      return;
    }
    this.updatePresets();
    this.continueButton.disabled = !this.amountInput.value.trim();
    if (this.hasSubmitted) {
      this.checkForm();
    }
  }

  /**
   * Проверяет форму и переходит к подтверждению.
   * @param event
   */
  private handleSubmit(event: SubmitEvent): void {
    event.preventDefault();
    if (this.needsCheck || this.isSending) {
      return;
    }
    this.hasSubmitted = true;
    if (!this.checkForm()) {
      this.form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    const { amount, message } = this.values();
    const amountMinor = parseMoneyMinor(amount);
    if (amountMinor === null) {
      return;
    }
    const feeMinor = Math.round(amountMinor * DONATION_FEE_PERCENT / 100);
    const label = formatMoney(amountMinor);
    requireElement<HTMLElement>(this.dialog, '[data-donate-amount]').textContent = label;
    requireElement<HTMLElement>(this.dialog, '[data-donate-fee]').textContent = formatMoney(feeMinor);
    requireElement<HTMLElement>(this.dialog, '[data-donate-author-amount]').textContent = formatMoney(amountMinor - feeMinor);
    requireElement<HTMLElement>(this.dialog, '[data-donate-anonymous]').hidden = !this.anonymousInput.checked;
    requireElement<HTMLElement>(this.dialog, '[data-donate-message]').textContent = message;
    requireElement<HTMLElement>(this.dialog, '[data-donate-message-box]').hidden = !message;
    this.sendLabel = this.pending ? 'Проверить пожертвование' : `Отправить ${label}`;
    this.setSending(this.isSending);
    setAlert(this.error, null);
    this.showStep('confirm');
  }

  /**
   * Блокирует кнопки на время запроса.
   * @param isSending
   */
  private setSending(isSending: boolean): void {
    this.isSending = isSending;
    this.sendButton.disabled = isSending || this.readOnly || this.needsCheck;
    this.backButton.disabled = isSending;
    this.dialog.querySelectorAll<HTMLButtonElement>('[data-modal-close]').forEach((button) => {
      button.disabled = isSending;
    });
    this.sendButton.textContent = isSending ? SENDING_LABEL : this.sendLabel;
    this.form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement>('input, textarea, button')
      .forEach((element) => { element.disabled = isSending || this.needsCheck || this.pending !== null; });
    this.continueButton.hidden = this.needsCheck;
    this.continueButton.disabled = isSending || this.needsCheck || !this.amountInput.value.trim();
    requireElement<HTMLElement>(this.form, '[data-donate-check]').hidden = !this.needsCheck;
  }

  /** Отправляет пожертвование и показывает итог. */
  private async send(): Promise<void> {
    const context = this.context;
    const recipient = this.recipient;
    if (!recipient || !context || !isSessionCurrent(context) || this.isSending || this.readOnly
      || this.needsCheck || this.destroyed || !this.isSessionValid()) {
      return;
    }
    const { author, postId } = recipient;
    const { amount, message } = this.values();
    const amountMinor = parseMoneyMinor(amount);
    if (amountMinor === null) {
      return;
    }
    const retry = this.pending !== null;
    const pending: PendingPayment<DonationInput> = this.pending ?? {
      body: {
        request_key: createUuid(),
        post_id: postId,
        amount_minor: amountMinor,
        currency: 'RUB',
        provider: 'yookassa',
        save_payment_method: false,
        message: message || null,
        is_anonymous: this.anonymousInput.checked,
      },
      context: { path: this.returnPath, label: this.returnLabel, authorName: author.nickname, amountMinor },
    };
    const { body } = pending;
    this.pending = pending;
    writePendingDonation(context.userId, author.id, pending);
    this.setSending(true);
    try {
      const result = await sendDonation(author.id, body);
      if (this.destroyed || this.context !== context || !isSessionCurrent(context) || !this.isSessionValid()) {
        return;
      }
      writePendingDonation(context.userId, author.id, null);
      this.pending = null;
      if (!this.dialog.open) {
        if (result.status === 'paid') {
          this.resetForm();
          showToast(SENT_MESSAGE);
        }
        return;
      }
      if (result.status === 'paid') {
        this.resetForm();
        this.showSuccess(author, body.amount_minor, !!body.message);
      } else if (result.status === 'failed' || result.status === 'canceled') {
        this.showError(PAYMENT_FAILED_ERROR);
      } else {
        openPayment(context.userId, result.id, pending.context, result.confirmation_url);
      }
    } catch (err) {
      if (this.destroyed || this.context !== context || !isSessionCurrent(context)) {
        return;
      }
      if (!(err instanceof ApiError)) {
        throw err;
      }
      if (!this.dialog.open) {
        return;
      }
      if (!err.isCsrfError && err.status === 400 && err.code === 'invalid_post_id') {
        this.pending = null;
        writePendingDonation(context.userId, author.id, null);
        this.showError(DONATE_POST_ERROR);
        return;
      }
      if (!err.isCsrfError && err.status === 409) {
        this.needsCheck = true;
        this.pending = { ...pending, conflicted: true };
        writePendingDonation(context.userId, author.id, this.pending);
      } else if (!retry && err.status >= 400 && err.status < 500 && !err.isMutationTimeout) {
        this.pending = null;
        writePendingDonation(context.userId, author.id, null);
      }
      const text = err.isCsrfError ? err.text : DONATE_ERROR_MESSAGES[err.status] ?? DONATE_ERROR;
      this.showError(this.pending && !this.needsCheck
        ? 'Проверьте пожертвование повторно. Сумма и сообщение сохранены.'
        : text);
    } finally {
      this.setSending(false);
    }
  }

  /**
   * Возвращает к форме с плашкой ошибки.
   * @param text
   */
  private showError(text: string): void {
    setAlert(this.error, text, this.needsCheck ? DONATE_CONFLICT_TITLE : DONATE_ERROR_TITLE);
    this.showStep('form');
  }

  /**
   * Показывает шаг благодарности.
   * @param author
   * @param amountMinor
   * @param hasMessage
   */
  private showSuccess(author: PostAuthor, amountMinor: number, hasMessage: boolean): void {
    requireElement<HTMLElement>(this.dialog, '[data-donate-summary]').textContent = `${author.nickname} · ${formatMoney(amountMinor)}`;
    requireElement<HTMLElement>(this.dialog, '[data-donate-success-note]').hidden = !hasMessage;
    this.showStep('success');
  }
}
