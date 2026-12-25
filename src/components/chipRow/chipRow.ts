import { requireElement } from '@/utils/helpers/dom.ts';

/** Показывает стрелки при переполнении и возвращает функцию показа кнопки целиком. */
export function bindChipRow(root: HTMLElement, signal: AbortSignal): (button: HTMLButtonElement) => void {
  const row = requireElement<HTMLElement>(root, '[data-chip-row]');
  const viewport = requireElement<HTMLElement>(row, '[data-chip-viewport]');
  const items = requireElement<HTMLElement>(row, '[data-chip-items]');
  const back = requireElement<HTMLButtonElement>(row, '[data-chip-back]');
  const forward = requireElement<HTMLButtonElement>(row, '[data-chip-forward]');
  let drag: { pointerId: number; x: number; scrollLeft: number; moved: boolean } | undefined;
  let suppressClick = false;
  const sync = () => {
    const view = viewport.getBoundingClientRect();
    const content = items.getBoundingClientRect();
    // Учитываем округление позиции прокрутки в координатах CSS-пикселей viewport.
    const tolerance = 1;
    const overflowing = content.width - view.width >= tolerance;
    viewport.toggleAttribute('data-draggable', overflowing);
    back.setAttribute('aria-disabled', String(!overflowing || view.left - content.left < tolerance));
    forward.setAttribute('aria-disabled', String(!overflowing || content.right - view.right < tolerance));
  };
  const move = (button: HTMLButtonElement, direction: number) => {
    if (button.getAttribute('aria-disabled') !== 'true') {
      viewport.scrollBy({ left: direction * viewport.clientWidth * 0.85 });
    }
  };
  const reveal = (button: HTMLButtonElement) => {
    const view = viewport.getBoundingClientRect();
    if (!view.width || !items.contains(button) || button.hidden) {
      return;
    }

    sync();
    const chip = button.getBoundingClientRect();
    const style = getComputedStyle(viewport);
    const scale = view.width / parseFloat(style.width);
    const edge = parseFloat(style.scrollPaddingLeft) * scale;
    const left = view.left + (back.getAttribute('aria-disabled') === 'true' ? 0 : edge);
    const right = view.right - (forward.getAttribute('aria-disabled') === 'true' ? 0 : edge);
    const delta = chip.left < left ? chip.left - left : Math.max(0, chip.right - right);
    // Округляем наружу, чтобы градиент не перекрывал дробный край кнопки.
    const distance = Math.sign(delta) * Math.ceil(Math.abs(delta) / scale);
    viewport.scrollBy({ left: distance, behavior: 'instant' });
  };
  back.addEventListener('click', () => move(back, -1), { signal });
  forward.addEventListener('click', () => move(forward, 1), { signal });
  viewport.addEventListener('scroll', sync, { signal });
  viewport.addEventListener('pointerdown', (event) => {
    suppressClick = false;
    if (event.pointerType === 'mouse' && event.button === 0 && viewport.hasAttribute('data-draggable')) {
      drag = { pointerId: event.pointerId, x: event.clientX, scrollLeft: viewport.scrollLeft, moved: false };
    }
  }, { signal });
  const finishDrag = () => {
    if (drag) {
      suppressClick = drag.moved;
      drag = undefined;
      viewport.removeAttribute('data-dragging');
    }
  };
  window.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    const distance = drag.x - event.clientX;
    if (!drag.moved) {
      if (Math.abs(distance) < 5) {
        return;
      }
      drag.moved = true;
      viewport.setPointerCapture(event.pointerId);
      viewport.setAttribute('data-dragging', '');
    }
    viewport.scrollTo({ left: drag.scrollLeft + distance, behavior: 'instant' });
  }, { signal });
  const finishOnPointer = (event: PointerEvent) => {
    if (event.pointerId === drag?.pointerId) {
      finishDrag();
    }
  };
  window.addEventListener('pointerup', finishOnPointer, { signal });
  window.addEventListener('pointercancel', finishOnPointer, { signal });
  viewport.addEventListener('lostpointercapture', finishOnPointer, { signal });
  window.addEventListener('blur', finishDrag, { signal });
  viewport.addEventListener('click', (event) => {
    if (suppressClick && event.detail > 0) {
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
    }
  }, { capture: true, signal });
  viewport.addEventListener('focusin', ({ target }) => {
    if (target instanceof HTMLButtonElement && target.matches(':focus-visible')) {
      reveal(target);
    }
  }, { signal });

  const observer = new ResizeObserver(sync);
  observer.observe(viewport);
  observer.observe(items);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  sync();
  return reveal;
}
