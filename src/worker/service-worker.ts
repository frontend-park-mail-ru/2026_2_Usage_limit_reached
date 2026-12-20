import { readReply, UPDATE, UPDATE_LOCK } from '../app/appUpdateProtocol.ts';

declare const self: ServiceWorkerGlobalScope;
declare const __APP_PRECACHE__: {
  version: string;
  assets: { url: string; revision: string }[];
};

const CACHE_PREFIX = 'usage-limit-reached-app-';
const CACHE_NAME = CACHE_PREFIX + __APP_PRECACHE__.version;
const assetPaths = new Set(__APP_PRECACHE__.assets.map(({ url }) => url));
let checkingTabs = false;
let finishActivation: (() => void) | undefined;

function ask(peer: Client, message: string, ports: MessagePort[]): Promise<unknown> {
  const { port1, port2 } = new MessageChannel();
  ports.push(port1);
  peer.postMessage(message, [port2]);
  return readReply(port1);
}

function findTabs(): Promise<readonly WindowClient[]> {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true });
}

/** Согласование выполняет сам ожидающий worker, удерживая запуск новых вкладок до активации. */
async function updateWhenReady(candidate: ServiceWorker): Promise<void> {
  const ports: MessagePort[] = [];
  let committed = false;
  checkingTabs = true;
  try {
    await self.navigator.locks.request(UPDATE_LOCK, { ifAvailable: true }, async (lock) => {
      const { active, waiting } = self.registration;
      if (!lock || waiting !== candidate || active?.state !== 'activated') {
        return;
      }
      const tabs = await findTabs();
      const ready = await Promise.all(tabs.map((tab) => ask(tab, UPDATE.probe, ports)));
      // Только клиенты, сверившие версию со своим контроллером, участвуют в активации.
      if (!ready.length || !ready.every((reply) => reply === true)) {
        return;
      }
      const replies = new Map(tabs.map((tab) => [tab.id, ask(tab, UPDATE.reserve, ports)]));
      await Promise.all(replies.values());
      for (const tab of await findTabs()) {
        if (await replies.get(tab.id) !== true) {
          return;
        }
      }
      if (self.registration.waiting !== candidate) {
        return;
      }
      const activated = new Promise<boolean>((resolve) => {
        finishActivation = () => resolve(true);
        candidate.addEventListener('statechange', () => {
          if (candidate.state === 'redundant') {
            resolve(false);
          }
        });
      });
      await self.skipWaiting();
      committed = await activated;
    });
  } finally {
    for (const port of ports) {
      if (!committed) {
        port.postMessage(false);
      }
      port.close();
    }
    checkingTabs = false;
  }
}

/** Полностью подготавливает новую сборку, при ошибке удаляет её незавершённый кэш. */
async function cacheApplication(): Promise<void> {
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(__APP_PRECACHE__.assets.map(({ url, revision }) => new Request(url, {
      cache: 'reload',
      credentials: 'omit',
      integrity: 'sha256-' + btoa(revision.replace(/../g, (byte) => String.fromCharCode(parseInt(byte, 16)))),
    })));
  } catch (error) {
    await caches.delete(CACHE_NAME);
    throw error;
  }
}

/** Удаляет только старые кэши приложения после смены активного worker. */
async function activateApplication(): Promise<void> {
  const names = await caches.keys();
  await Promise.all(names
    .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
    .map((name) => caches.delete(name)));
  await self.clients.claim();
}

/** Возвращает ресурс именно активной сборки, не смешивая версии приложения. */
async function readApplicationAsset(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE_NAME);
  return await cache.match(request) ?? fetch(request);
}

/** Обрабатывает только ресурсы сборки и переходы по SPA, API остаётся в сети. */
function handleFetch(event: FetchEvent): void {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin
    || url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    return;
  }
  if (assetPaths.has(url.pathname) && !url.search) {
    event.respondWith(readApplicationAsset(request));
    return;
  }
  const isResource = url.pathname.startsWith('/assets/') || /\.[^/]+$/.test(url.pathname);
  if (request.mode === 'navigate' && !isResource) {
    event.respondWith(readApplicationAsset(new Request(new URL('/index.html', self.location.origin))));
  }
}

self.addEventListener('install', (event) => {
  const install = event as ExtendableEvent & {
    addRoutes?: (rules: { condition: { urlPattern: string }; source: 'network' }[]) => Promise<void>;
  };
  // Запросы API не должны удерживать старый worker при активации нового.
  void install.addRoutes?.(['/api', '/api/*'].map((urlPattern) => ({ condition: { urlPattern }, source: 'network' })));
  event.waitUntil(cacheApplication());
});
self.addEventListener('activate', (event) => {
  event.waitUntil(activateApplication().finally(() => finishActivation?.()));
});
self.addEventListener('message', (event) => {
  const candidate = self.registration.waiting;
  if (event.data === UPDATE.version) {
    event.ports[0]?.postMessage(__APP_PRECACHE__.version);
  } else if (event.data === UPDATE.attempt && candidate && candidate.state === 'installed'
    && self.serviceWorker === candidate && !checkingTabs && self.navigator.locks) {
    event.waitUntil(updateWhenReady(candidate));
  }
});
self.addEventListener('fetch', handleFetch);

export {};

