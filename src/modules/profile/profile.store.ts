import { appDispatcher } from '@/modules/flux/appDispatcher.ts';
import type { SavedProfileNavigation } from './profile.types.ts';

let saved: SavedProfileNavigation | undefined;

appDispatcher.register((action) => {
  if (action.type === 'profile/navigation') {
    saved = action.saved;
  }
});

/** Возвращает результат сохранения для синхронного перехода к профилю. */
function getSavedNavigation(): SavedProfileNavigation | undefined {
  return saved;
}

export const profileStore = { getSavedNavigation };
