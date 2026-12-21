import * as authApi from '@/modules/api/auth.ts';
import { getProfile, getProfilePosts } from '@/modules/api/profile.ts';
import type { LoginData, SignupData } from '@/modules/api/auth.types.ts';
import { ApiError } from '@/modules/api/request.ts';
import { invalidateCsrfRequests, notifyCsrfSessionChange, resetCsrfToken } from '@/modules/api/csrf.ts';
import { appDispatcher } from '@/modules/flux/appDispatcher.ts';
import type { SessionContext } from './auth.types.ts';
import type { Profile, ProfilePostsQuery } from '@/modules/api/profile.types.ts';
import { captureOfflineToken, captureOfflineClearFallback, clearOfflineCopy, invalidateOfflineCopy, saveOfflineProfile, saveOfflinePosts } from '@/modules/offline/offline.storage.ts';
import type { OfflineClearToken } from '@/modules/offline/offline.types.ts';
import { DEFAULT_PROFILE_POSTS_QUERY } from '@/modules/api/profile.constants.ts';
import { authStore } from './auth.store.ts';

let sessionVersion = 0;
let confirmedSession: SessionContext | undefined;
let pendingChangeVersion: number | undefined;
let profileRequest: { version: number; promise: Promise<Profile | undefined> } | undefined;

/** Очищает копию актуальной сессии и сохраняет состояние гостя. */
export async function expireSession(
  expected: OfflineClearToken | undefined = confirmedSession?.offlineToken,
  notifyTabs = true,
): Promise<boolean> {
  const version = sessionVersion;
  const anonymous = !confirmedSession && pendingChangeVersion === undefined
    && expected && 'ownerId' in expected && expected.ownerId === null;
  const cleared = anonymous ? true : await clearOfflineCopy(expected, () => version === sessionVersion);
  if (cleared === false || version !== sessionVersion) {
    return false;
  }
  if (pendingChangeVersion === version) {
    pendingChangeVersion = undefined;
  }
  sessionVersion += 1;
  confirmedSession = undefined;
  resetCsrfToken();
  if (notifyTabs) {
    notifyCsrfSessionChange();
  }
  appDispatcher.dispatch({ type: 'auth/guest' });
  return true;
}

/** Объединяет одновременные проверки одной сессии, не сохраняя завершённый ответ. */
export function checkSession(): Promise<Profile | undefined> {
  const version = sessionVersion;
  if (profileRequest?.version === version) {
    return profileRequest.promise;
  }
  const promise = loadSessionProfile().finally(() => {
    if (profileRequest?.promise === promise) {
      profileRequest = undefined;
    }
  });
  profileRequest = { version, promise };
  return promise;
}

/** Проверяет профиль онлайн, сохраняет минимальную копию и подтверждает владельца. */
async function loadSessionProfile(): Promise<Profile | undefined> {
  const version = sessionVersion;
  const canUpdate = pendingChangeVersion === undefined;
  const isCurrent = () => canUpdate && version === sessionVersion && pendingChangeVersion === undefined;
  const fallback = confirmedSession?.offlineToken ?? captureOfflineClearFallback();
  const token = await captureOfflineToken();
  if (!isCurrent()) {
    return undefined;
  }
  try {
    const profile = await getProfile();
    if (!isCurrent()) {
      return undefined;
    }
    if (typeof profile.user.id !== 'string' || !profile.user.id) {
      throw new ApiError(200, 'invalid profile user id');
    }
    const saved = await saveOfflineProfile(token, profile, isCurrent);
    if (saved === null || !isCurrent()) {
      return undefined;
    }
    if (confirmedSession?.userId !== profile.user.id
      || confirmedSession?.offlineToken?.generation !== saved?.generation) {
      if (confirmedSession?.userId !== profile.user.id) {
        resetCsrfToken();
      }
      if (confirmedSession) {
        sessionVersion += 1;
        invalidateCsrfRequests();
      }
      confirmedSession = Object.freeze({ userId: profile.user.id, offlineToken: saved });
    }
  appDispatcher.dispatch({ type: 'auth/authenticated', user: { ...profile.user, isAuthor: !!profile.author } });
    return profile;
  } catch (error) {
    if (!isCurrent()) {
      return undefined;
    }
    if (error instanceof ApiError && !error.isCsrfFailure && (error.status === 403 || error.status === 404)) {
      const cleared = await clearOfflineCopy(token ?? fallback, isCurrent);
      if (cleared === false || !isCurrent()) {
        return undefined;
      }
    }
    // Проверка после межвкладочного уведомления не должна отправлять его обратно.
    const wasAuthenticated = authStore.getState().status === 'authenticated';
    if (error instanceof ApiError && error.isUnauthorized && !await expireSession(token ?? fallback, wasAuthenticated)) {
      return undefined;
    }
    throw error;
  }
}

/** Возвращает версию для отклонения устаревшего отображения страницы. */
export function getSessionVersion(): number {
  return sessionVersion;
}

/** Убирает данные из памяти по уведомлению вкладки, не подтверждая выход. */
export function invalidateSessionMemory(): void {
  sessionVersion += 1;
  confirmedSession = undefined;
  resetCsrfToken();
  appDispatcher.dispatch({ type: 'auth/unknown' });
}

/** Инвалидирует только память вкладки после изменения ревизии в другой вкладке. */
export async function handleOfflineSessionChange(): Promise<void> {
  const session = confirmedSession;
  const token = await captureOfflineToken();
  if (session !== confirmedSession || pendingChangeVersion !== undefined) {
    return;
  }
  if (session && token && session.offlineToken?.generation !== token.generation) {
    sessionVersion += 1;
    confirmedSession = undefined;
    resetCsrfToken();
    appDispatcher.dispatch({ type: 'auth/unknown' });
  }
}

/** Возвращает контекст только после подтверждения собственного профиля. */
export function getSessionContext(): SessionContext | undefined {
  return pendingChangeVersion === undefined ? confirmedSession : undefined;
}

/** Проверяет, что подтверждённый аккаунт не сменился и выход не выполняется. */
export function isSessionCurrent(context: SessionContext): boolean {
  return context === getSessionContext();
}

/** Выполняет запрос аккаунта, устаревшие результаты и ошибки игнорируются. */
export async function runSessionRequest<T>(context: SessionContext, request: () => Promise<T>): Promise<T | undefined> {
  const version = sessionVersion;
  const isCurrent = () => version === sessionVersion && isSessionCurrent(context);
  if (!isCurrent()) {
    return undefined;
  }
  try {
    const result = await request();
    if (!isCurrent()) {
      return undefined;
    }
    const token = await captureOfflineToken();
    if (context.offlineToken && token && context.offlineToken.generation !== token.generation) {
      return undefined;
    }
    return isCurrent() ? result : undefined;
  } catch (error) {
    if (!isCurrent()) {
      return undefined;
    }
    if (error instanceof ApiError && error.isUnauthorized) {
      if (!await expireSession(context.offlineToken)) {
        return undefined;
      }
    }
    throw error;
  }
}

/** После успешного изменения отзывает копию и отклоняет прежние GET. */
export async function runSessionMutation<T>(context: SessionContext, request: () => Promise<T>): Promise<T | undefined> {
  if (!isSessionCurrent(context)) {
    return undefined;
  }
  let result: T | undefined;
  let responseError: ApiError | undefined;
  try {
    result = await request();
  } catch (error) {
    if (error instanceof ApiError && error.isMutationResponseTimeout) {
      responseError = error;
    } else {
      if (!isSessionCurrent(context)) {
        return undefined;
      }
      if (error instanceof ApiError && error.isUnauthorized && !await expireSession(context.offlineToken)) {
        return undefined;
      }
      throw error;
    }
  }
  // Успех меняет данные владельца даже после сброса памяти другой вкладкой.
  const cleared = await invalidateOfflineCopy(context.userId, context.offlineToken);
  if (cleared === false || !isSessionCurrent(context)) {
    return undefined;
  }
  // Отказ IndexedDB уже оставил отметку отзыва и уведомил другие вкладки.
  const token = await captureOfflineToken();
  if (!isSessionCurrent(context)) {
    return undefined;
  }
  sessionVersion += 1;
  invalidateCsrfRequests();
  confirmedSession = Object.freeze({ userId: context.userId, offlineToken: token });
  if (responseError) {
    throw responseError;
  }
  return result;
}

/** Загружает посты, ответ от прежней сессии игнорируется. */
export async function loadProfilePosts(query: ProfilePostsQuery = DEFAULT_PROFILE_POSTS_QUERY, isCurrent: () => boolean = () => true) {
  const context = getSessionContext();
  if (!context || !isCurrent()) {
    return undefined;
  }
  const parameters: ProfilePostsQuery = { sort: query.sort, limit: query.limit ?? DEFAULT_PROFILE_POSTS_QUERY.limit };
  if (query.cursor !== undefined) {
    parameters.cursor = query.cursor;
  }
  const token = await captureOfflineToken(true);
  let posts;
  try {
    posts = await runSessionRequest(context, () => getProfilePosts(parameters));
  } catch (error) {
    if (isCurrent() && error instanceof ApiError && error.status === 403 && !error.isCsrfFailure) {
      const cleared = await clearOfflineCopy(context.offlineToken, () => isSessionCurrent(context));
      if (cleared === false || !isSessionCurrent(context)) {
        return undefined;
      }
    }
    throw error;
  }
  if (!posts || !isCurrent() || !isSessionCurrent(context) || posts.items.some((item) => item.author.id !== context.userId)) {
    return undefined;
  }
  const expected = token?.generation === context.offlineToken?.generation ? token : undefined;
  const saved = await saveOfflinePosts(expected, posts, parameters, () => isCurrent() && isSessionCurrent(context));
  return saved !== false && isCurrent() && isSessionCurrent(context) ? posts : undefined;
}

/**
 * После входа или регистрации сохраняет JSON без подтверждённого ID владельца.
 * Пароль не попадает в store. Ответ старого запроса не меняет состояние.
 */
async function authenticate(request: () => ReturnType<typeof authApi.login>): Promise<void> {
  const version = ++sessionVersion;
  pendingChangeVersion = version;
  invalidateCsrfRequests();
  try {
    const fallback = confirmedSession?.offlineToken ?? captureOfflineClearFallback();
    const token = await captureOfflineToken();
    if (version !== sessionVersion) {
      return;
    }
    const user = await request();
    if (version === sessionVersion) {
      resetCsrfToken();
    }
    const cleared = version === sessionVersion
      ? await clearOfflineCopy(token ?? fallback, () => version === sessionVersion) : false;
    if (cleared !== false && version === sessionVersion) {
      confirmedSession = undefined;
      pendingChangeVersion = undefined;
      notifyCsrfSessionChange();
      appDispatcher.dispatch({ type: 'auth/authenticated', user });
    }
  } finally {
    if (pendingChangeVersion === version) {
      pendingChangeVersion = undefined;
    }
    void handleOfflineSessionChange();
  }
}

/** Входит в аккаунт и передаёт ошибки запроса форме. */
export function login(data: LoginData): Promise<void> {
  return authenticate(() => authApi.login(data));
}

/** Регистрирует пользователя и сохраняет его в store. */
export function signup(data: SignupData): Promise<void> {
  return authenticate(() => authApi.signup(data));
}

/** После выхода сохраняет состояние гостя, в том числе при ответе 401. */
export async function logout(): Promise<void> {
  const version = ++sessionVersion;
  pendingChangeVersion = version;
  invalidateCsrfRequests();
  const fallback = confirmedSession?.offlineToken ?? captureOfflineClearFallback();
  const token = await captureOfflineToken();
  try {
    if (version !== sessionVersion) {
      return;
    }
    await authApi.logout();
    if (version === sessionVersion) {
      resetCsrfToken();
      await expireSession(token ?? fallback);
    }
  } catch (err) {
    if (version === sessionVersion && err instanceof ApiError && err.isUnauthorized) {
      await expireSession(token ?? fallback);
    }
    throw err;
  } finally {
    if (pendingChangeVersion === version) {
      pendingChangeVersion = undefined;
    }
    void handleOfflineSessionChange();
  }
}
