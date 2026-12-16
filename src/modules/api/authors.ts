import { request } from './request.ts';

interface AuthorSearchItem {
  username: string;
  nickname: string;
  avatar_url: string | null;
  bio: string;
}

interface AuthorSearchPage {
  items: AuthorSearchItem[];
  next_cursor: string | null;
}

/** Ищет авторов по отображаемому имени, имени пользователя и категориям. */
export function searchAuthors(q: string, categories: string[], cursor: string | null): Promise<AuthorSearchPage> {
  const params = new URLSearchParams();
  if (q) {
    params.set('q', q);
  }
  categories.forEach((category) => params.append('category', category));
  if (cursor !== null) {
    params.set('cursor', cursor);
  }
  return request<AuthorSearchPage>(`/authors?${params}`);
}
