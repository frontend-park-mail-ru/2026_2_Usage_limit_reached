/** Находит карточку рядом с курсором, если между ними нет редактируемого текста. */
function adjacentCard(content: HTMLElement, range: Range, backward: boolean): HTMLElement | undefined {
  let node = range.startContainer;
  let offset = range.startOffset;
  while (node !== content) {
    const parent = node.parentNode;
    const edge = backward ? 0 : node instanceof Text ? node.length : node.childNodes.length;
    const emptyLine = node.childNodes.length === 1 && node.firstChild instanceof HTMLBRElement;
    if (!parent || (offset !== edge && !emptyLine)) {
      return;
    }
    offset = Array.prototype.indexOf.call(parent.childNodes, node) + (backward ? 0 : 1);
    node = parent;
  }
  const direction = backward ? 'previousSibling' : 'nextSibling';
  let candidate: ChildNode | null = content.childNodes[offset - (backward ? 1 : 0)] ?? null;
  while (candidate instanceof Text && !candidate.data.trim()) {
    candidate = candidate[direction];
  }
  return candidate instanceof HTMLElement && candidate.hasAttribute('data-attachment') ? candidate : undefined;
}

/** Запрашивает подтверждение, когда удаление текста затрагивает вложение. */
export function bindAttachmentDeletion(
  content: HTMLElement,
  confirm: (card: HTMLElement, restore: () => void) => void,
  signal: AbortSignal,
): void {
  content.addEventListener('beforeinput', (event) => {
    if (!event.cancelable || !event.inputType.startsWith('delete')) {
      return;
    }
    const selection = document.getSelection();
    if (!selection?.rangeCount || !content.contains(selection.anchorNode) || !content.contains(selection.focusNode)) {
      return;
    }
    const selected = selection.getRangeAt(0);
    const ranges = event.getTargetRanges().map((target) => {
      const range = document.createRange();
      range.setStart(target.startContainer, target.startOffset);
      range.setEnd(target.endContainer, target.endOffset);
      return range;
    });
    if (!selected.collapsed) {
      ranges.push(selected);
    }
    let card = [...content.querySelectorAll<HTMLElement>('[data-attachment]')]
      .find((item) => ranges.some((range) => !range.collapsed && range.intersectsNode(item)));
    if (!card && selected.collapsed && (event.inputType === 'deleteContentBackward' || event.inputType === 'deleteContentForward')) {
      card = adjacentCard(content, selected, event.inputType === 'deleteContentBackward');
    }
    if (!card) {
      return;
    }
    event.preventDefault();
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection;
    confirm(card, () => {
      if (anchorNode && focusNode && content.contains(anchorNode) && content.contains(focusNode)) {
        content.focus({ preventScroll: true });
        selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
      }
    });
  }, { signal });
}
