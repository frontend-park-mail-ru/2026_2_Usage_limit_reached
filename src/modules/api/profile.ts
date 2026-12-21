import { request } from './request.ts';
import type { AvatarResponse, AuthorCreationInput, CreatedAuthor, Payout, PayoutHistory, PayoutMethodInput, PayoutRequestInput, PayoutSettings, Profile, ProfileBalance, ProfilePosts, ProfilePostsQuery, ProfileUpdate, PublicProfile } from './profile.types.ts';
import { DEFAULT_PROFILE_POSTS_QUERY, PAYOUT_HISTORY_LIMIT } from './profile.constants.ts';

/**
 * Получает профиль текущего пользователя.
 * @throws {ApiError}
 */
export const getProfile = () => request<Profile>('/profile/me');

export const getProfileBalance = (signal: AbortSignal) =>
  request<ProfileBalance>('/profile/me/balance', { signal, cache: 'no-store' });

export const getPayoutSettings = (signal: AbortSignal) =>
  request<PayoutSettings>('/profile/me/payout-settings', { signal, cache: 'no-store' });

export const bindPayoutMethod = (data: PayoutMethodInput, signal: AbortSignal) =>
  request<void>('/profile/me/payout-method', { method: 'PUT', data, signal, responseType: 'empty' });

export const revokePayoutMethod = (signal: AbortSignal) =>
  request<void>('/profile/me/payout-method', { method: 'DELETE', signal, responseType: 'empty' });

export const getPayoutHistory = (signal: AbortSignal) =>
  request<PayoutHistory>(`/profile/me/payouts?limit=${PAYOUT_HISTORY_LIMIT}`, { signal, cache: 'no-store' });

export const createPayout = (data: PayoutRequestInput, signal: AbortSignal) =>
  request<Payout>('/profile/me/payouts', { method: 'POST', data, signal });

/** Получает публичный профиль по имени пользователя. */
export const getPublicProfile = (username: string) =>
  request<PublicProfile>(`/users/${encodeURIComponent(username)}`);

/**
 * Сохраняет профиль.
 * @param data
 * @throws {ApiError}
 */
export const updateProfile = (data: ProfileUpdate) =>
  request<Profile>('/profile/me', { method: 'PUT', data });

/** Создаёт профиль автора для текущего пользователя. */
export const createAuthor = (data: AuthorCreationInput) =>
  request<CreatedAuthor>('/authors', { method: 'POST', data });

/**
 * Загружает аватар.
 * @param file
 * @throws {ApiError}
 */
export const uploadAvatar = (file: Blob) => {
  const data = new FormData();
  data.append('avatar', file, file.type === 'image/webp' ? 'avatar.webp' : 'avatar.png');
  return request<AvatarResponse>('/profile/me/avatar', { method: 'PUT', data });
};

/**
 * Удаляет аватар.
 * @throws {ApiError}
 */
export const deleteAvatar = () => request<void>('/profile/me/avatar', { method: 'DELETE', responseType: 'empty' });

/**
 * Получает посты текущего пользователя.
 * Загружает одну страницу, следующий cursor передаётся явно.
 * @param query
 * @throws {ApiError}
 */
export const getProfilePosts = ({ sort, limit, cursor }: ProfilePostsQuery = DEFAULT_PROFILE_POSTS_QUERY) => {
  const search = new URLSearchParams({ sort });
  if (limit !== undefined) {
    search.set('limit', String(limit));
  }
  if (cursor !== undefined) {
    search.set('cursor', cursor);
  }
  return request<ProfilePosts>(`/profile/me/posts?${search}`);
};
