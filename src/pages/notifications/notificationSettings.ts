import { ROUTES } from '@/app/paths.ts';
import template from './notificationSettings.hbs';

export const renderNotificationSettings = (): string => template({ backHref: ROUTES.notifications });
