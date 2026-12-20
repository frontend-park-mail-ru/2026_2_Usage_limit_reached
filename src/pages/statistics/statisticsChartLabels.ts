/** Расставляет подписи по ширине текста и положению точек или центров столбцов. */
export function bindStatisticsChartLabels(row: HTMLElement, desktopLimit: number, atEdges = false): () => void {
  const labels = [...row.querySelectorAll<HTMLElement>(':scope > span')];
  const mobile = window.matchMedia('(max-width: 720px)');
  let active = true;

  function layout(): void {
    const width = row.getBoundingClientRect().width;
    if (!active || width === 0) {
      return;
    }
    const measured = labels.map((label, index) => {
      const size = label.getBoundingClientRect().width;
      const fraction = atEdges && labels.length > 1 ? index / (labels.length - 1) : (index + 0.5) / labels.length;
      const left = Math.max(0, Math.min(fraction * width - size / 2, width - size));
      return { label, size, left };
    });
    labels.forEach((label) => { label.removeAttribute('data-shown'); });
    const maxCount = Math.min(labels.length, mobile.matches ? 3 : desktopLimit);
    for (let count = maxCount; count > 0; count -= 1) {
      const pickIndex = atEdges ? Math.floor : Math.round;
      const shown = Array.from({ length: count }, (_, index) =>
        measured[pickIndex(index * (labels.length - 1) / Math.max(1, count - 1))]);
      if (shown.every(({ left, size }, index) => size <= width
        && (index === 0 || left >= shown[index - 1].left + shown[index - 1].size + 8))) {
        shown.forEach(({ label, left }) => {
          label.style.left = `${left}px`;
          label.setAttribute('data-shown', '');
        });
        break;
      }
    }
  }

  const observer = new ResizeObserver(layout);
  observer.observe(row);
  mobile.addEventListener('change', layout);
  void document.fonts.ready.then(layout);
  return () => {
    active = false;
    observer.disconnect();
    mobile.removeEventListener('change', layout);
  };
}
