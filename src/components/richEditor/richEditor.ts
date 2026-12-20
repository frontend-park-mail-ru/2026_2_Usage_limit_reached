import { ActionMenu } from '@/components/actionMenu/actionMenu.ts';
import type { LinkDialog } from '@/components/linkDialog/linkDialog.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { sanitizeHtml } from '@/modules/sanitize/sanitize.ts';
import { createTextRange, getTextOffset, isInlineTagActive, toggleInlineTag } from './inlineTag.ts';
import { BLOCK_LABELS, FORMAT_COMMANDS, INLINE_TAGS, TEXT_BLOCKS } from './richEditor.constants.ts';
import type { AttachmentPosition, BlockType } from './richEditor.types.ts';

const CARET_PANEL_GAP = 4;
const LIST_COMMANDS = ['insertUnorderedList', 'insertOrderedList'];
const LINK_STYLES = [
  ['strong', 'strong, b'], ['em', 'em, i'], ['u', 'u'], ['s', 's, strike, del'],
] as const;

/** Редактор текста поста с панелью форматирования. */
export class RichEditor {
  private readonly content: HTMLElement;
  private readonly valueInput: HTMLInputElement;
  private readonly form: HTMLFormElement | null;
  private readonly controls: HTMLElement;
  private readonly toolbar: HTMLElement;
  private readonly tools: HTMLButtonElement[];
  private readonly blockLabel: HTMLElement;
  private readonly blockOptions: HTMLButtonElement[];
  private readonly headingHint: HTMLElement;
  private readonly blockMenu: ActionMenu;
  private readonly linkDialog: LinkDialog;
  private readonly linkButton: HTMLButtonElement;
  private readonly linkStatus: HTMLElement;
  private readonly onChange: () => void;
  private readonly onFocus: () => void;
  private readonly onInput: () => void;
  private readonly onFormattingShortcut: (event: KeyboardEvent) => void;
  private formattingFrame = 0;
  private readonly onPaste: (event: ClipboardEvent) => void;
  private readonly onDrop: (event: DragEvent) => void;
  private readonly onToolbarPointerDown: (event: PointerEvent) => void;
  private readonly onToolbarClick: (event: MouseEvent) => void;
  private readonly onSelectionChange: () => void;
  private readonly onSubmit: () => void;
  private savedRange: Range | null = null;
  private attachmentPosition: AttachmentPosition | null = null;

  /**
   * @param root
   * @param linkDialog
   * @param bottomActions
   * @param onChange
   */
  constructor(
    root: HTMLElement,
    linkDialog: LinkDialog,
    private readonly bottomActions: HTMLElement,
    onChange: () => void = () => {},
  ) {
    this.content = requireElement<HTMLElement>(root, '.rich-editor__content');
    this.valueInput = requireElement<HTMLInputElement>(root, '[data-rich-editor-value]');
    this.form = this.valueInput.form;
    this.controls = requireElement<HTMLElement>(root, '.rich-editor__controls');
    this.toolbar = requireElement<HTMLElement>(root, '.rich-editor__toolbar');
    this.tools = [...this.toolbar.querySelectorAll<HTMLButtonElement>('[data-command]')];
    this.blockLabel = requireElement<HTMLElement>(root, '[data-block-label]');
    this.headingHint = requireElement<HTMLElement>(root, '[data-heading-hint]');
    this.blockOptions = [...root.querySelectorAll<HTMLButtonElement>('.rich-editor__block-option')];
    this.blockMenu = new ActionMenu(requireElement<HTMLElement>(root, '.rich-editor__block'), (block) => this.setBlock(block), 'start');
    this.linkDialog = linkDialog;
    this.linkButton = requireElement<HTMLButtonElement>(root, '[data-link-button]');
    this.linkStatus = requireElement<HTMLElement>(root, '[data-link-selection-status]');
    this.onChange = onChange;

    this.onFocus = this.ensureParagraph.bind(this);
    this.onInput = this.handleInput.bind(this);
    this.onFormattingShortcut = this.handleFormattingShortcut.bind(this);
    this.onPaste = this.handlePaste.bind(this);
    this.onDrop = (event) => event.preventDefault();
    this.onToolbarPointerDown = (event) => event.preventDefault();
    this.onToolbarClick = this.handleToolbarClick.bind(this);
    this.onSelectionChange = this.handleSelectionChange.bind(this);
    this.onSubmit = this.handleSubmit.bind(this);

    document.execCommand('defaultParagraphSeparator', false, 'p');
    this.content.addEventListener('focus', this.onFocus);
    this.content.addEventListener('input', this.onInput);
    this.content.addEventListener('keydown', this.onFormattingShortcut);
    this.content.addEventListener('paste', this.onPaste);
    this.content.addEventListener('drop', this.onDrop);
    this.toolbar.addEventListener('pointerdown', this.onToolbarPointerDown);
    this.toolbar.addEventListener('click', this.onToolbarClick);
    document.addEventListener('selectionchange', this.onSelectionChange);
    this.form?.addEventListener('submit', this.onSubmit, true);
  }

  /** Возвращает текст и маркеры готовых вложений. */
  getHtml(): string {
    let body = this.content;
    if (body.querySelector('[data-attachment], [data-editor-empty-paragraph]')) {
      body = document.createElement('div');
      for (const node of this.content.childNodes) {
        const isCard = node instanceof HTMLElement && node.hasAttribute('data-attachment');
        body.append(node.cloneNode(!isCard));
      }
      body.querySelectorAll<HTMLElement>('[data-attachment]').forEach((card) => {
        const id = card.dataset.attachmentId;
        if (id) {
          const marker = document.createElement('figure');
          marker.dataset.attachmentId = id;
          card.replaceWith(marker);
        } else {
          card.remove();
        }
      });
      body.querySelectorAll('[data-editor-empty-paragraph]').forEach((paragraph) => {
        if (paragraph.textContent?.trim()) {
          paragraph.removeAttribute('data-editor-empty-paragraph');
        } else {
          paragraph.remove();
        }
      });
    }
    return body.textContent?.trim() || body.querySelector('li, figure[data-attachment-id]') ? body.innerHTML : '';
  }

  /** Возвращает позицию вставки, сохранённую при редактировании текста. */
  getAttachmentPosition(): AttachmentPosition | null {
    const selection = document.getSelection();
    if (document.activeElement === this.content && selection?.rangeCount) {
      return this.captureAttachmentPosition(selection.getRangeAt(0));
    }
    return this.attachmentPosition;
  }

  /** Возвращает фокус к текущему выделению текста. */
  focusText(): void {
    this.restoreSelection();
  }

  private captureAttachmentPosition(range: Range): AttachmentPosition | null {
    if (!this.content.contains(range.endContainer)) {
      return null;
    }
    if (range.endContainer === this.content) {
      return { before: this.content.childNodes[range.endOffset] ?? null };
    }
    let node = range.endContainer;
    while (node.parentNode && node.parentNode !== this.content) {
      node = node.parentNode;
    }
    if (node instanceof HTMLElement && node.hasAttribute('data-editor-empty-paragraph')) {
      return { before: node };
    }
    return {
      before: node.nextSibling,
      point: node instanceof HTMLParagraphElement
        ? { paragraph: node, node: range.endContainer, offset: range.endOffset }
        : undefined,
    };
  }

  /** Отделяет конец абзаца, сохраняя разметку по обе стороны курсора. */
  private splitParagraph(point: NonNullable<AttachmentPosition['point']>): ChildNode | null | undefined {
    const { paragraph } = point;
    let { node, offset } = point;
    const size = (node: Node) => node instanceof CharacterData ? node.length : node.childNodes.length;
    if (paragraph.parentNode !== this.content || !paragraph.contains(node) || offset > size(node)) {
      return undefined;
    }
    // На краю форматированного фрагмента поднимаем точку к границе его узла.
    while (node !== paragraph && (offset === 0 || offset === size(node))) {
      const parent = node.parentNode!;
      offset = Array.prototype.indexOf.call(parent.childNodes, node) + (offset === 0 ? 0 : 1);
      node = parent;
    }
    if (node === paragraph && offset === 0) {
      return paragraph;
    }
    if (node === paragraph && offset === size(paragraph)) {
      return paragraph.nextSibling;
    }
    const suffix = document.createRange();
    suffix.setStart(node, offset);
    suffix.setEnd(paragraph, paragraph.childNodes.length);
    const continuation = paragraph.cloneNode(false) as HTMLParagraphElement;
    continuation.append(suffix.extractContents());
    paragraph.after(continuation);
    return continuation;
  }

  /** Вставляет карточку и ставит курсор в начало текста под ней. */
  insertAttachment(card: HTMLElement, position: AttachmentPosition | null): void {
    const tail = this.content.querySelector(':scope > [data-editor-empty-paragraph]:last-child');
    const before = position?.before;
    const split = position?.point ? this.splitParagraph(position.point) : undefined;
    const next = split !== undefined ? split : before?.parentNode === this.content ? before : tail;
    this.content.insertBefore(card, next);
    this.ensureGapBefore(card);
    this.focusAt(card.nextSibling);
    this.sync();
  }

  private createEmptyParagraph(): HTMLParagraphElement {
    const paragraph = document.createElement('p');
    paragraph.setAttribute('data-editor-empty-paragraph', '');
    paragraph.append(document.createElement('br'));
    return paragraph;
  }

  private ensureGapBefore(card: HTMLElement): void {
    const previous = this.contentSibling(card.previousSibling, 'previousSibling');
    if (previous instanceof HTMLElement && previous.hasAttribute('data-attachment')) {
      card.before(this.createEmptyParagraph());
    }
  }

  private contentSibling(node: ChildNode | null, direction: 'nextSibling' | 'previousSibling'): ChildNode | null {
    while (node && (node.nodeType === Node.COMMENT_NODE || (node instanceof Text && !node.data.trim()))) {
      node = node[direction];
    }
    return node;
  }

  private focusAt(next: ChildNode | null): void {
    next = this.contentSibling(next, 'nextSibling');
    const block = next instanceof HTMLElement && next.matches('ol, ul') ? next.querySelector(':scope > li') : next;
    const editable = block instanceof Text
      || (block instanceof HTMLElement && block.isContentEditable && block.matches(`${TEXT_BLOCKS}, div`));
    let target = editable ? block : null;
    if (!target) {
      target = this.createEmptyParagraph();
      this.content.insertBefore(target, next);
    }
    const range = document.createRange();
    range.selectNodeContents(target);
    range.collapse(true);
    this.content.focus({ preventScroll: true });
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    this.handleSelectionChange();
    const bounds = range.getClientRects()[0] ?? (target instanceof HTMLElement ? target.getBoundingClientRect() : null);
    if (bounds) {
      this.revealCaret(bounds);
    }
  }

  /** Прокручивает к строке только если она вышла из видимой области. */
  private caretScrollOffset(bounds: DOMRect): number {
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? window.innerHeight);
    const lineBottom = bounds.top + (parseFloat(getComputedStyle(this.content).lineHeight) || bounds.height);
    const visibleTop = this.getVisibleTextTop(bounds.top, lineBottom, top);
    const editor = this.content.getBoundingClientRect();
    const panel = this.bottomActions.getBoundingClientRect();
    const blocksEditor = panel.width > 0 && panel.height > 0
      && panel.left < editor.right && panel.right > editor.left
      && panel.top < Math.min(editor.bottom, bottom) && panel.bottom > Math.max(editor.top, top);
    const visibleBottom = blocksEditor ? panel.top : bottom;
    if (bounds.top < visibleTop) {
      return bounds.top - visibleTop;
    }
    return lineBottom > visibleBottom ? lineBottom - visibleBottom + (blocksEditor ? CARET_PANEL_GAP : 0) : 0;
  }

  private revealCaret(bounds: DOMRect): void {
    const offset = this.caretScrollOffset(bounds);
    if (offset) {
      window.scrollBy({ top: offset, behavior: 'instant' });
    }
  }

  /** Сопровождает курсор при появлении превью, пока пользователь остаётся у карточки. */
  trackAttachmentPreview(card: HTMLElement, signal: AbortSignal): (update: () => void) => void {
    const paragraph = card.nextElementSibling;
    const caret = () => {
      const selection = document.getSelection();
      if (document.activeElement !== this.content || card.nextElementSibling !== paragraph
        || !(paragraph instanceof HTMLParagraphElement) || !selection?.rangeCount
        || !paragraph.contains(selection.anchorNode) || !paragraph.contains(selection.focusNode)) {
        return null;
      }
      const range = document.createRange();
      range.setStart(selection.focusNode!, selection.focusOffset);
      range.collapse(true);
      return range.getClientRects()[0] ?? paragraph.getBoundingClientRect();
    };
    const initialScroll = window.scrollY;
    let scrolled = false;
    window.addEventListener('scroll', () => { scrolled ||= window.scrollY !== initialScroll; }, { passive: true, signal });
    return (update) => {
      const before = !scrolled && window.scrollY === initialScroll ? caret() : null;
      const wasVisible = before && Math.abs(this.caretScrollOffset(before)) < 1;
      update();
      const after = wasVisible ? caret() : null;
      if (after) {
        this.revealCaret(after);
      }
    };
  }

  /** Убирает карточку и возвращает курсор к месту удаления. */
  removeAttachment(card: HTMLElement): void {
    const { nextSibling } = card;
    const previous = this.contentSibling(card.previousSibling, 'previousSibling');
    card.remove();
    if (previous instanceof HTMLElement && previous.hasAttribute('data-editor-empty-paragraph')) {
      previous.remove();
    }
    this.focusAt(nextSibling);
    this.sync();
  }

  /**
   * Подставляет содержимое без вызова onChange.
   * @param html
   * @param restoreAttachment
   */
  setValue(html: string, restoreAttachment?: (id: string) => HTMLElement): void {
    this.content.innerHTML = sanitizeHtml(html, !!restoreAttachment);
    this.savedRange = null;
    this.attachmentPosition = null;
    if (restoreAttachment) {
      this.content.querySelectorAll<HTMLElement>('figure[data-attachment-id]').forEach((marker) => {
        const card = restoreAttachment(marker.getAttribute('data-attachment-id') ?? '');
        marker.replaceWith(card);
        this.ensureGapBefore(card);
      });
      const last = this.contentSibling(this.content.lastChild, 'previousSibling');
      if (last instanceof HTMLElement && last.hasAttribute('data-attachment')) {
        this.content.append(this.createEmptyParagraph());
      }
    }
    this.sync();
  }

  /** Снимает обработчики. */
  destroy(): void {
    this.blockMenu.destroy();
    this.content.removeEventListener('focus', this.onFocus);
    this.content.removeEventListener('input', this.onInput);
    this.content.removeEventListener('keydown', this.onFormattingShortcut);
    cancelAnimationFrame(this.formattingFrame);
    this.content.removeEventListener('paste', this.onPaste);
    this.content.removeEventListener('drop', this.onDrop);
    this.toolbar.removeEventListener('pointerdown', this.onToolbarPointerDown);
    this.toolbar.removeEventListener('click', this.onToolbarClick);
    document.removeEventListener('selectionchange', this.onSelectionChange);
    this.form?.removeEventListener('submit', this.onSubmit, true);
  }

  /** Обновляет скрытое поле формы и подсказку. */
  private sync(): void {
    this.valueInput.value = this.getHtml();
    this.content.toggleAttribute('data-empty', !this.valueInput.value && !this.content.querySelector('[data-attachment]'));
  }

  /** Кладёт в форму очищенное содержимое перед отправкой. */
  private handleSubmit(): void {
    this.valueInput.value = sanitizeHtml(this.getHtml(), true);
  }

  /** Заворачивает текст без абзаца в абзац и ставит курсор в его конец. */
  private ensureParagraph(): void {
    if (this.content.querySelector('p, h3, ul, ol, [data-attachment]')) {
      return;
    }
    const paragraph = this.createEmptyParagraph();
    if (this.content.textContent) {
      paragraph.removeAttribute('data-editor-empty-paragraph');
      paragraph.replaceChildren(...this.content.childNodes);
    }
    this.content.replaceChildren(paragraph);
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    range.collapse(false);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
  }

  /** Ввод текста. */
  private handleInput(): void {
    this.linkStatus.textContent = '';
    this.ensureParagraph();
    this.content.querySelectorAll('[data-editor-empty-paragraph]').forEach((paragraph) => {
      if (paragraph.textContent?.trim()) {
        paragraph.removeAttribute('data-editor-empty-paragraph');
      }
    });
    this.sync();
    this.onChange();
  }

  /**
   * Вставляет из буфера только очищенную разметку.
   * @param event
   */
  private handlePaste(event: ClipboardEvent): void {
    event.preventDefault();
    const html = event.clipboardData?.getData('text/html');
    if (html) {
      this.run('insertHTML', sanitizeHtml(html));
    } else {
      this.run('insertText', event.clipboardData?.getData('text/plain') ?? '');
    }
  }

  /**
   * Кнопки панели.
   * @param event
   */
  private handleToolbarClick(event: MouseEvent): void {
    if (!(event.target instanceof Element)) {
      return;
    }
    const tool = event.target.closest<HTMLElement>('[data-command]');
    if (tool?.getAttribute('aria-disabled') === 'true') {
      return;
    }
    const command = tool?.dataset.command;
    if (command && FORMAT_COMMANDS.includes(command)) {
      this.format(command);
    } else if (event.target.closest('[data-link-button]')) {
      this.openLinkDialog();
    }
  }

  /** Запоминает выделение внутри поля и подсвечивает кнопки. */
  private handleSelectionChange(): void {
    if (!this.content.isConnected) {
      this.destroy();
      return;
    }
    const selection = document.getSelection();
    if (!selection?.rangeCount || !this.content.contains(selection.anchorNode)) {
      return;
    }
    this.savedRange = selection.getRangeAt(0).cloneRange();
    if (document.activeElement === this.content) {
      this.attachmentPosition = this.captureAttachmentPosition(this.savedRange);
      const viewport = window.visualViewport;
      const viewportTop = viewport?.offsetTop ?? 0;
      const bounds = this.savedRange.getBoundingClientRect();
      const availableHeight = (viewport?.height ?? window.innerHeight) - this.controls.offsetHeight;
      if (bounds.height > 0 && bounds.height <= availableHeight) {
        const visibleTop = this.getVisibleTextTop(bounds.top, bounds.bottom, viewportTop);
        if (visibleTop > viewportTop) {
          window.scrollBy(0, bounds.top - visibleTop);
        }
      }
    }
    this.updateToolbar();
  }

  /** Учитывает панель, если она закрывает строку с курсором. */
  private getVisibleTextTop(lineTop: number, lineBottom: number, viewportTop: number): number {
    const panel = this.controls.getBoundingClientRect();
    return panel.top < lineBottom && panel.bottom > lineTop ? Math.max(viewportTop, panel.bottom) : viewportTop;
  }

  /** Считывает состояние панели после обработки сочетания браузером. */
  private handleFormattingShortcut(event: KeyboardEvent): void {
    if ((!event.ctrlKey && !event.metaKey) || event.altKey || event.shiftKey
      || event.isComposing || !['KeyB', 'KeyI', 'KeyU'].includes(event.code)) {
      return;
    }
    const selection = document.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (event.code === 'KeyB' && this.touchesBlock(range, 'h3')) {
      event.preventDefault();
      this.savedRange = range;
      this.format('bold');
      return;
    }
    cancelAnimationFrame(this.formattingFrame);
    this.formattingFrame = requestAnimationFrame(() => {
      if (document.activeElement === this.content) {
        this.updateToolbar();
      }
    });
  }

  /** Учитывает полные и частичные блоки, включая пустые пункты списка. */
  private touchesBlock(range: Range | null, selector: 'h3' | 'li'): boolean {
    if (!range) {
      return false;
    }
    return [...this.content.querySelectorAll(selector)].some((block) => range.intersectsNode(block));
  }

  /** Показывает, какое оформление стоит под курсором. */
  private updateToolbar(): void {
    const range = this.savedRange;
    const heading = this.touchesBlock(range, 'h3');
    const editingLink = Boolean(this.getLinkSelection(range).link);
    this.linkButton.setAttribute('aria-pressed', String(editingLink));
    this.linkButton.setAttribute('aria-label', editingLink ? 'Редактировать ссылку' : 'Добавить ссылку');
    for (const tool of this.tools) {
      const command = tool.dataset.command ?? '';
      const headingBold = command === 'bold' && heading;
      const tag = headingBold ? 'strong' : INLINE_TAGS[command];
      if (command === 'bold') {
        tool.setAttribute('aria-disabled', String(headingBold && !!range?.collapsed));
      } else if (LIST_COMMANDS.includes(command)) {
        tool.setAttribute('aria-disabled', String(heading));
      }
      if (tag === 'u') {
        if (editingLink) {
          tool.setAttribute('aria-disabled', 'true');
          tool.setAttribute('aria-description', 'Подчёркивание ссылки задаётся её оформлением');
        } else {
          tool.removeAttribute('aria-disabled');
          tool.removeAttribute('aria-description');
        }
      }
      const isActive = headingBold && range?.collapsed ? false
        : tag && range && (!range.collapsed || (tag === 'u' && editingLink))
        ? isInlineTagActive(this.content, range, tag)
        : document.queryCommandState(command);
      tool.setAttribute('aria-pressed', String(isActive));
    }
    const block: BlockType = heading ? 'h3' : 'p';
    const inList = this.touchesBlock(range, 'li');
    this.headingHint.hidden = !inList;
    this.blockLabel.textContent = BLOCK_LABELS[block];
    for (const option of this.blockOptions) {
      option.setAttribute('aria-checked', String(option.dataset.action === block));
      if (option.dataset.action === 'h3') {
        option.setAttribute('aria-disabled', String(inList));
        if (inList) {
          option.setAttribute('aria-describedby', this.headingHint.id);
        } else {
          option.removeAttribute('aria-describedby');
        }
      }
    }
  }

  /** Возвращает фокус и выделение в поле. */
  private restoreSelection(force = false): void {
    const selection = document.getSelection();
    if (!force && document.activeElement === this.content && selection?.rangeCount && this.content.contains(selection.anchorNode)) {
      return;
    }
    this.content.focus();
    let range = this.savedRange;
    if (!range) {
      range = document.createRange();
      range.selectNodeContents(this.content);
      range.collapse(false);
    }
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  /**
   * Выполняет команду форматирования в поле.
   * @param command
   * @param value
   */
  private run(command: string, value?: string): void {
    this.restoreSelection();
    document.execCommand(command, false, value);
    this.updateToolbar();
  }

  /**
   * Применяет явное строчное оформление к выделению.
   * @param command
   */
  private format(command: string): void {
    const range = this.savedRange;
    const heading = this.touchesBlock(range, 'h3');
    if (heading && LIST_COMMANDS.includes(command)) {
      return;
    }
    const headingBold = command === 'bold' && heading;
    if (headingBold && range?.collapsed) {
      return;
    }
    const tag = headingBold ? 'strong' : INLINE_TAGS[command];
    if (!tag || !range || range.collapsed) {
      this.run(command);
      return;
    }
    const start = getTextOffset(this.content, range.startContainer, range.startOffset);
    const end = getTextOffset(this.content, range.endContainer, range.endOffset);
    if (headingBold && this.spansTextBlocks(range)) {
      this.restoreSelection();
      this.content.classList.add('rich-editor__content_formatting-bold');
      try {
        document.execCommand('bold');
      } finally {
        this.content.classList.remove('rich-editor__content_formatting-bold');
      }
    } else {
      const draft = this.content.cloneNode(true) as HTMLElement;
      toggleInlineTag(draft, createTextRange(draft, start, end), tag);
      const selector = headingBold ? 'p, h3, li:not(:has(h3))' : TEXT_BLOCKS;
      const drafts = [...draft.querySelectorAll<HTMLElement>(selector)];
      const blocks = [...this.content.querySelectorAll<HTMLElement>(selector)];
      this.content.focus();
      blocks.forEach((block, index) => {
        const html = drafts[index]?.innerHTML;
        if (html !== undefined && html !== block.innerHTML) {
          this.replaceBlockContent(block, html);
        }
      });
    }
    this.savedRange = createTextRange(this.content, start, end);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(this.savedRange);
    this.updateToolbar();
  }

  private spansTextBlocks(range: Range): boolean {
    const findBlock = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest(TEXT_BLOCKS);
    const start = findBlock(range.startContainer);
    return !start || start !== findBlock(range.endContainer);
  }

  /**
   * Заменяет содержимое блока через insertHTML, чтобы правку отменял Ctrl+Z.
   * @param block
   * @param html
   */
  private replaceBlockContent(block: HTMLElement, html: string): void {
    const range = document.createRange();
    range.selectNodeContents(block);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    document.execCommand('insertHTML', false, html);
  }

  /**
   * Меняет тип текущего абзаца.
   * @param block
   */
  private setBlock(block: string): void {
    if (Object.hasOwn(BLOCK_LABELS, block) && !(block === 'h3' && this.touchesBlock(this.savedRange, 'li'))) {
      this.run('formatBlock', `<${block}>`);
    }
  }

  /** Определяет блоки и ссылки по тексту, который действительно попал в выделение. */
  private getLinkSelection(range: Range | null) {
    const blocks = new Set<Element>();
    const links = new Set<Element | null>();
    if (range?.collapsed) {
      const start = range.startContainer;
      links.add((start instanceof Element ? start : start.parentElement)?.closest('a[href]') ?? null);
    } else if (range) {
      const walker = document.createTreeWalker(this.content, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!range.intersectsNode(node)) {
          continue;
        }
        const start = node === range.startContainer ? range.startOffset : 0;
        const end = node === range.endContainer ? range.endOffset : node.textContent!.length;
        if (start >= end) {
          continue;
        }
        const block = node.parentElement?.closest(`${TEXT_BLOCKS}, div`) ?? this.content;
        if (block === this.content && !node.textContent?.trim()) {
          continue;
        }
        blocks.add(block);
        links.add(node.parentElement?.closest('a[href]') ?? null);
      }
    }
    const link = links.size === 1 ? links.values().next().value : null;
    return { multipleBlocks: blocks.size > 1, link: link instanceof HTMLAnchorElement ? link : null };
  }

  /** Переносит на новую подпись оформление, общее для всех её текстовых узлов. */
  private replaceLinkText(link: HTMLAnchorElement, text: string): void {
    const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent) {
        nodes.push(node as Text);
      }
    }
    let content: Node = document.createTextNode(text);
    for (const [tag, selector] of LINK_STYLES) {
      if (nodes.length && nodes.every((node) => link.contains(node.parentElement?.closest(selector) ?? null))) {
        const wrapper = document.createElement(tag);
        wrapper.append(content);
        content = wrapper;
      }
    }
    link.replaceChildren(content);
  }

  /** Меняет одну ссылку через историю редактора, сохраняя её обрамление. */
  private editLink(existing: HTMLAnchorElement, range: Range, href: string | null, text?: string): void {
    this.savedRange = range;
    this.restoreSelection(true);
    if (text === undefined && href === existing.getAttribute('href')) {
      return;
    }
    const start = getTextOffset(existing, range.startContainer, range.startOffset);
    const end = getTextOffset(existing, range.endContainer, range.endOffset);
    const block = existing.closest<HTMLElement>(TEXT_BLOCKS) ?? this.content;
    const offset = getTextOffset(block, existing, 0);
    const index = [...block.querySelectorAll('a')].indexOf(existing);
    const draft = block.cloneNode(true) as HTMLElement;
    const edited = draft.querySelectorAll('a')[index];
    if (href === null) {
      edited.replaceWith(...edited.childNodes);
    } else {
      edited.setAttribute('href', href);
      if (text !== undefined) {
        this.replaceLinkText(edited, text);
      }
    }
    this.replaceBlockContent(block, draft.innerHTML);
    const link = block.querySelectorAll('a')[index];
    if (href === null) {
      this.savedRange = createTextRange(block, offset + start, offset + end);
    } else if (link && text === undefined) {
      this.savedRange = createTextRange(link, start, end);
    } else if (link) {
      const caret = document.createRange();
      caret.setStartAfter(link);
      caret.collapse(true);
      this.savedRange = caret;
    }
    this.restoreSelection(true);
    this.updateToolbar();
  }

  /** Открывает окно для выделения или для ссылки под курсором. */
  private openLinkDialog(): void {
    const range = this.savedRange?.cloneRange() ?? null;
    const { multipleBlocks, link: existing } = this.getLinkSelection(range);
    this.linkStatus.textContent = '';
    if (multipleBlocks) {
      this.restoreSelection(true);
      this.linkStatus.textContent = 'Выделите текст в одном абзаце или пункте списка';
      return;
    }
    const text = existing?.textContent ?? (!range || range.collapsed ? '' : undefined);
    const values = {
      text,
      href: existing?.getAttribute('href') ?? undefined,
      remove: existing && range ? () => this.editLink(existing, range, null) : undefined,
    };
    this.linkDialog.open(values, (href, caption, textChanged) => {
      if (existing && range) {
        this.editLink(existing, range, href, textChanged ? caption : undefined);
        return;
      }
      this.savedRange = range;
      this.restoreSelection(true);
      if (range && !range.collapsed) {
        this.run('createLink', href);
        return;
      }
      const link = document.createElement('a');
      link.href = href;
      link.textContent = caption;
      this.run('insertHTML', sanitizeHtml(link.outerHTML));
    }, () => {
      this.savedRange = range;
      this.restoreSelection(true);
    });
  }
}
