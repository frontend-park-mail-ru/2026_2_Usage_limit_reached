import notFoundTemplate from './notFound.hbs';
import { getUnavailableBackLink } from '@/utils/helpers/postNavigation.ts';

/** Возвращает HTML страницы 404. */
export function renderNotFound(): string {
  return notFoundTemplate({ back: getUnavailableBackLink() });
}
