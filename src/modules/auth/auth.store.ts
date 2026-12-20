import { appDispatcher } from '@/modules/flux/appDispatcher.ts';
import type { AuthState } from './auth.types.ts';

let state: AuthState = Object.freeze({ status: 'unknown', user: null });
const listeners = new Set<() => void>();

appDispatcher.register((action) => {
  if (action.type === 'auth/authenticated') {
    state = Object.freeze({
      status: 'authenticated',
      user: Object.freeze({
        id: action.user.id,
        username: action.user.username,
        nickname: action.user.nickname,
        avatar_url: action.user.avatar_url,
        isAuthor: action.user.isAuthor,
      }),
    });
  } else if (action.type === 'auth/guest' || action.type === 'auth/unknown') {
    state = Object.freeze({ status: action.type === 'auth/guest' ? 'guest' : 'unknown', user: null });
  } else {
    return;
  }
  for (const listener of listeners) {
    listener();
  }
});

/** Возвращает текущее состояние, которое нельзя изменить напрямую. */
function getState(): AuthState {
  return state;
}

/** Подписывает на изменения store и возвращает функцию отписки. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const authStore = { getState, subscribe };
