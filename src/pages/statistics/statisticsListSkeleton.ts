import type { StatisticsListState } from './statisticsList.ts';

type Phase = StatisticsListState<unknown>['loading'];

/** Откладывает показ скелетонов только при догрузке. */
export function bindStatisticsListSkeleton(signal: AbortSignal, ...groups: HTMLElement[]) {
  let phase: Phase;
  let visible = false;
  let timer: number | undefined;

  function show(shown: boolean, more = false): void {
    for (const group of groups) {
      group.toggleAttribute('data-loading-more', more);
      group.hidden = !shown;
    }
  }

  function render(): void {
    window.clearTimeout(timer);
    show(phase === 'initial');
    if (phase === 'more' && visible) {
      timer = window.setTimeout(() => show(true, true), 200);
    }
  }

  signal.addEventListener('abort', () => {
    window.clearTimeout(timer);
    show(false);
  }, { once: true });

  return {
    update(loading: Phase): void {
      phase = loading;
      render();
    },
    setVisible(value: boolean): void {
      if (value !== visible) {
        visible = value;
        if (phase === 'more') {
          render();
        }
      }
    },
  };
}
