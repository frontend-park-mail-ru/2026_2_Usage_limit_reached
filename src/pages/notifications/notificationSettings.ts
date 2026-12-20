import { ROUTES } from '@/app/paths.ts';
import { checkSession, getSessionContext, isSessionCurrent, runSessionRequest } from '@/modules/auth/auth.actions.ts';
import type { SessionContext } from '@/modules/auth/auth.types.ts';
import { getNotificationSettings, updateNotificationSettings } from '@/modules/api/notifications.ts';
import type { NotificationSettings } from '@/modules/api/notifications.types.ts';
import { ApiError } from '@/modules/api/request.ts';
import { requireElement } from '@/utils/helpers/dom.ts';
import { NOTIFICATION_SETTINGS_SAVE_ERROR } from './notificationSettings.constants.ts';
import template from './notificationSettings.hbs';

export const renderNotificationSettings = (): string => template({ backHref: ROUTES.notifications });

const pendingWrites = new WeakMap<SessionContext, Promise<void>>();

function field(settings: NotificationSettings, name: string) {
  const [group, key] = name.split('.') as [keyof NotificationSettings, string?];
  return key ? [settings[group] as object, key] as const : [settings, group] as const;
}

function withChanges(settings: NotificationSettings, changes: ReadonlyMap<string, boolean | string>): NotificationSettings {
  const next = structuredClone(settings);
  for (const [name, value] of changes) {
    const [target, key] = field(next, name);
    Reflect.set(target, key, value);
  }
  return next;
}

export function initNotificationSettings(root: HTMLElement): () => void {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const form = requireElement<HTMLFormElement>(root, '[data-notification-settings-form]');
  const loading = requireElement<HTMLElement>(root, '[data-notification-settings-loading]');
  const loadError = requireElement<HTMLElement>(root, '[data-notification-settings-load-error]');
  const retry = requireElement<HTMLButtonElement>(root, '[data-notification-settings-retry]');
  const saveError = requireElement<HTMLElement>(form, '[data-notification-settings-save-error]');
  const controls = [...form.querySelectorAll<HTMLInputElement>('input')];
  const changes = new Map<string, boolean | string>();
  let saved: NotificationSettings | undefined;
  let needsRead = false;

  function syncGroups(): void {
    for (const control of controls) {
      const id = control.getAttribute('aria-controls');
      if (id) {
        requireElement<HTMLElement>(form, `#${id}`).hidden = !control.checked;
      }
    }
  }

  function show(settings: NotificationSettings): void {
    const visible = withChanges(settings, changes);
    for (const control of controls) {
      const [target, key] = field(visible, control.name);
      const value: unknown = Reflect.get(target, key);
      control.checked = control.type === 'radio' ? control.value === value : value === true;
    }
    syncGroups();
    form.hidden = false;
  }

  async function load(): Promise<void> {
    loadError.hidden = true;
    loading.hidden = false;
    try {
      if (!getSessionContext()) {
        await checkSession();
      }
      const context = getSessionContext();
      if (!context || signal.aborted) {
        return;
      }
      await pendingWrites.get(context);
      if (signal.aborted) {
        return;
      }
      saved = await runSessionRequest(context, () => getNotificationSettings(signal));
      if (saved && !signal.aborted) {
        show(saved);
      }
    } catch {
      loadError.hidden = signal.aborted;
    } finally {
      loading.hidden = true;
    }
  }

  async function flush(context: SessionContext): Promise<void> {
    while (saved && isSessionCurrent(context) && (changes.size > 0 || needsRead)) {
      if (needsRead) {
        const latest = await runSessionRequest(context, () => getNotificationSettings()).catch(() => undefined);
        if (!latest) {
          return;
        }
        saved = latest;
        needsRead = false;
      } else {
        const next = withChanges(saved, changes);
        changes.clear();
        try {
          const result = await runSessionRequest(context, () => updateNotificationSettings(next));
          if (!result) {
            return;
          }
          saved = result;
        } catch (error) {
          needsRead = !(error instanceof ApiError) || (!error.isCsrfError
            && (error.status === 0 || error.status >= 500 || (error.status >= 200 && error.status < 300)));
          if (!signal.aborted && isSessionCurrent(context)) {
            saveError.textContent = NOTIFICATION_SETTINGS_SAVE_ERROR;
          }
        }
      }
      if (!signal.aborted && isSessionCurrent(context)) {
        show(saved);
      }
    }
  }

  form.addEventListener('change', (event) => {
    const control = event.target;
    const context = getSessionContext();
    if (!(control instanceof HTMLInputElement) || !context || !saved) {
      return;
    }
    changes.set(control.name, control.type === 'radio' ? control.value : control.checked);
    syncGroups();
    if (!pendingWrites.has(context)) {
      saveError.textContent = '';
      const job = flush(context).finally(() => { pendingWrites.delete(context); });
      pendingWrites.set(context, job);
    }
  }, { signal });
  retry.addEventListener('click', () => { void load(); }, { signal });
  void load();
  return () => lifetime.abort();
}
