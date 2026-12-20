import { CHECK_DELAY, readReply, REPLY_TIMEOUT, UPDATE, UPDATE_LOCK } from './appUpdateProtocol.ts';

let savesInProgress = 0;

export function trackAppSave(busy: boolean): void {
  savesInProgress += busy ? 1 : -1;
}

async function getWorkerBuild(worker: ServiceWorker): Promise<unknown> {
  const { port1, port2 } = new MessageChannel();
  try {
    worker.postMessage(UPDATE.version, [port2]);
    return await readReply(port1);
  } catch {
    return undefined;
  } finally {
    port1.close();
  }
}

function watchRegistration(registration: ServiceWorkerRegistration): void {
  const attempt = () => registration.waiting?.postMessage(UPDATE.attempt);
  let checking = false;
  const check = async () => {
    attempt();
    if (checking || registration.waiting) {
      return;
    }
    checking = true;
    try {
      if (navigator.locks) {
        await navigator.locks.request(`${UPDATE_LOCK}-check`, { ifAvailable: true }, async (lock) => {
          if (lock) {
            await registration.update();
          }
        });
      } else {
        await registration.update();
      }
    } catch {
      // Текущая версия доступна и при ошибке проверки или установки.
    } finally {
      checking = false;
    }
  };
  const watchInstall = () => registration.installing?.addEventListener('statechange', attempt);
  registration.addEventListener('updatefound', watchInstall);
  watchInstall();
  void check();
  window.setInterval(attempt, REPLY_TIMEOUT);
  window.setInterval(check, CHECK_DELAY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void check();
    }
  });
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
}

/** Устанавливает защиту до запуска роутера, в том числе при открытии вкладки в момент обновления. */
export async function registerServiceWorker(start: () => void, hasChanges: () => boolean): Promise<void> {
  if (!__SERVICE_WORKER_ENABLED__ || !window.isSecureContext || !('serviceWorker' in navigator)) {
    start();
    return;
  }

  const serviceWorker = navigator.serviceWorker;
  const locks = navigator.locks;
  const version = document.querySelector<HTMLMetaElement>('meta[name="app-version"]')?.content;
  let controller = serviceWorker.controller;
  let compatible = false;
  let reserved = false;
  let reloading = false;
  let composing = false;
  const reload = () => {
    if (!reloading) {
      reloading = true;
      window.location.reload();
    }
  };
  document.addEventListener('compositionstart', () => { composing = true; });
  document.addEventListener('compositionend', () => { composing = false; });

  serviceWorker.addEventListener('controllerchange', () => {
    const next = serviceWorker.controller;
    if (next && (controller || reserved) && next !== controller) {
      reload();
    } else if (next && !controller) {
      void getWorkerBuild(next).then((build) => { compatible = !!version && version === build; });
    }
    controller = next;
  });
  serviceWorker.addEventListener('message', ({ data, ports: [port], source }) => {
    if (!port || (data !== UPDATE.probe && data !== UPDATE.reserve)) {
      return;
    }
    const ready = !!locks && compatible && !reserved && !reloading && !composing && !savesInProgress && !hasChanges();
    if (ready && data === UPDATE.reserve) {
      // Модальные dialog выходят из-под inert родителя.
      const focused = document.activeElement;
      const frozen = [document.documentElement, ...document.querySelectorAll<HTMLDialogElement>('dialog[open]')]
        .filter((element) => !element.inert);
      frozen.forEach((element) => { element.inert = true; });
      reserved = true;
      const release = () => {
        reserved = false;
        frozen.forEach((element) => { element.inert = false; });
        if (focused instanceof HTMLElement && document.activeElement === document.body) {
          focused.focus({ preventScroll: true });
        }
        port.close();
        source?.removeEventListener('statechange', onStateChange);
      };
      const onStateChange = () => {
        if (source instanceof ServiceWorker && source.state === 'redundant') {
          release();
        }
      };
      port.onmessage = release;
      source?.addEventListener('statechange', onStateChange);
      onStateChange();
    }
    port.postMessage(ready);
    if (data !== UPDATE.reserve || !ready) {
      port.close();
    }
  });

  if (locks) {
    await locks.request(UPDATE_LOCK, { mode: 'shared' }, async () => {
      const current = serviceWorker.controller;
      const build = current && await getWorkerBuild(current);
      if (current) {
        compatible = !!version && version === build;
      }
      const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
      if (typeof build === 'string' && version && version !== build && navigation?.type !== 'reload') {
        reload();
      }
      if (!reloading) {
        start();
      }
    });
  } else {
    start();
  }
  if (reloading) {
    return;
  }
  try {
    const registration = await serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    watchRegistration(registration);
  } catch (error) {
    console.warn('Не удалось зарегистрировать Service Worker', error);
  }
}
