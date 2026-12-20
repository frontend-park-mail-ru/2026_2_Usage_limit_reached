import { matchRoute, postRoute, ROUTES } from '@/app/paths.ts';
import type { NavigationPath, RoutePath } from '@/app/paths.ts';

const SOURCE_PARAM = 'sourcePost';

/** Безопасно разбирает локальный адрес без якоря. */
function parseLocalPath(value: unknown): URL | undefined {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) {
    return undefined;
  }
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin && !url.hash ? url : undefined;
  } catch {
    return undefined;
  }
}

/** Принимает только локальные адреса списков, из которых открывают посты. */
export function getPostListPath(value: unknown): NavigationPath | undefined {
  const url = parseLocalPath(value);
  if (!url) {
    return undefined;
  }
  const pattern = matchRoute(url.pathname)?.pattern;
  if (pattern !== ROUTES.home && pattern !== ROUTES.feed
    && pattern !== ROUTES.profile && pattern !== ROUTES.publicProfile && pattern !== ROUTES.notifications) {
    return undefined;
  }
  return (url.pathname + url.search) as NavigationPath;
}

/** Восстанавливает источник из ссылки или истории, в том числе после редактора. */
export function getPostReturnSource(): NavigationPath | undefined {
  const explicit = getPostListPath(new URLSearchParams(window.location.search).get('returnTo'));
  if (explicit) {
    return explicit;
  }
  const from: unknown = history.state?.from;
  const list = getPostListPath(from);
  if (list) {
    return list;
  }
  const url = parseLocalPath(from);
  if (url) {
    const pattern = matchRoute(url.pathname)?.pattern;
    if (pattern === ROUTES.post || pattern === ROUTES.postEdit || pattern === ROUTES.postNew) {
      return getPostListPath(url.searchParams.get('returnTo'));
    }
  }
  return undefined;
}

export function getPostReturnPath(fallback: NavigationPath = ROUTES.home): NavigationPath {
  return getPostReturnSource() ?? fallback;
}

/** Сохраняет источник в адресе для перезагрузки и открытия в новой вкладке. */
export function withPostReturnPath(path: RoutePath, returnTo?: NavigationPath): NavigationPath {
  return returnTo ? `${path}?${new URLSearchParams({ returnTo })}` : path;
}

/** Добавляет источник к уже очищенным ссылкам только при показе текста поста. */
export function addPostSourceToLinks(body: HTMLElement, postId: string): void {
  const source = withPostReturnPath(postRoute(postId), getPostReturnSource());
  for (const link of body.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const url = new URL(link.href);
    if (url.origin !== window.location.origin) {
      continue;
    }
    const match = matchRoute(url.pathname);
    if (match?.pattern === ROUTES.post && match.params.id === postId) {
      continue;
    }
    url.searchParams.set(SOURCE_PARAM, source);
    link.href = url.href;
  }
}

/** Выбирает безопасный адрес возврата для недоступной страницы. */
export function getUnavailableBackLink(): { href: NavigationPath; label: string } {
  const params = new URLSearchParams(window.location.search);
  const fallback = { href: ROUTES.feed, label: 'К ленте' } as const;
  const hasSource = params.has(SOURCE_PARAM);
  const source = parseLocalPath(hasSource ? params.get(SOURCE_PARAM) : getPostReturnSource());
  if (!source || source.searchParams.has(SOURCE_PARAM)) {
    return fallback;
  }

  const match = matchRoute(source.pathname);
  const listPath = getPostListPath(source.pathname + source.search);
  if (!hasSource && listPath && match?.pattern === ROUTES.notifications) {
    return { href: listPath, label: 'К уведомлениям' };
  }
  if (!hasSource && listPath && (match?.pattern === ROUTES.feed || match?.pattern === ROUTES.home)) {
    return { href: listPath, label: 'К ленте' };
  }
  const current = matchRoute(window.location.pathname);
  const segment = match?.params.id ?? match?.params.username ?? '';
  if (!/^[\p{L}\p{N}_-]+$/u.test(segment)) {
    return fallback;
  }
  if (match?.pattern === ROUTES.post && hasSource) {
    const value = source.searchParams.get('returnTo');
    const returnTo = getPostListPath(value);
    if ((value !== null && !returnTo) || (current?.pattern === ROUTES.post && current.params.id === segment)) {
      return fallback;
    }
    return { href: withPostReturnPath(postRoute(segment), returnTo), label: 'К исходному посту' };
  }
  if (listPath && match?.pattern === ROUTES.publicProfile
    && !(current?.pattern === ROUTES.publicProfile && current.params.username === segment)) {
    return { href: listPath, label: 'К профилю автора' };
  }
  return fallback;
}
