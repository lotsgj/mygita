import test from 'node:test';
import assert from 'node:assert/strict';

function element() {
  const listeners = new Map();
  return {
    hidden: true, disabled: false,
    addEventListener(name, listener) { listeners.set(name, listener); },
    click() { listeners.get('click')?.({}); }
  };
}

test('required update persists offline and retries after reconnecting', async () => {
  const elements = new Map(['pwa-update-notice', 'pwa-status-notice', 'pwa-update-action', 'pwa-update-dismiss', 'pwa-status-message', 'required-update-action', 'required-update-status'].map((id) => [id, element()]));
  const storage = new Map();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { addEventListener() {} } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { addEventListener() {}, getElementById: (id) => elements.get(id), querySelectorAll: () => [] } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false, serviceWorker: { controller: {} } } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) } });
  const { PwaManager } = await import('../../js/pwa.js');
  const manager = new PwaManager({ appVersion: '1.1' });
  manager.requireUpdate('4.99999999-999999');
  assert.match(elements.get('required-update-status').textContent, /internet/i);
  const reopened = new PwaManager({ appVersion: '1.1' });
  assert.equal(reopened.restoreRequiredUpdate(), true);
  await reopened.retryRequiredUpdate();
  assert.match(elements.get('required-update-status').textContent, /internet/i);
  navigator.onLine = true;
  let activated = false;
  reopened.registration = { waiting: { postMessage() { activated = true; } } };
  await reopened.retryRequiredUpdate();
  assert.equal(activated, true);
});

test('PWA update lifecycle deduplicates notice events and confirms installation after reload', async () => {
  const elements = new Map([
    ['pwa-update-notice', element()], ['pwa-status-notice', element()], ['pwa-update-action', element()],
    ['pwa-update-dismiss', element()], ['pwa-status-message', element()]
  ]);
  const storage = new Map();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { addEventListener() {} } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { addEventListener() {}, getElementById: (id) => elements.get(id), querySelectorAll: () => [] } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key) => storage.get(key) || null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key)
  } });
  Object.defineProperty(globalThis, 'fetch', { configurable: true, value: async () => ({ ok: true, async json() { return { version: '1.01Oct2026-100000' }; } }) });
  const { PwaManager } = await import('../../js/pwa.js');
  const events = [];
  const installed = [];
  const manager = new PwaManager({ appVersion: '1.01Oct2026-090000', onEvent: (name, details) => events.push({ name, details }), onInstalled: (version) => installed.push(version) });
  manager.registration = { waiting: { postMessage(message) { assert.deepEqual(message, { type: 'SKIP_WAITING' }); } } };
  await manager.showUpdate();
  await manager.showUpdate();
  assert.equal(events.filter((event) => event.name === 'pwa_update_available').length, 1);
  manager.applyUpdate();
  assert.equal(events.at(-1).name, 'pwa_update_accepted');
  const next = new PwaManager({ appVersion: '1.01Oct2026-100000', onEvent: (name, details) => events.push({ name, details }), onInstalled: (version) => installed.push(version) });
  next.completePendingUpdate();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(events.at(-1).name, 'pwa_update_completed');
  assert.deepEqual(installed, ['1.01Oct2026-100000']);
  assert.equal(storage.has('gitaverse-pending-update'), false);
});

test('a resumed installed PWA checks for updates and throttles repeated foreground events', async () => {
  const elements = new Map([
    ['pwa-update-notice', element()], ['pwa-status-notice', element()], ['pwa-update-action', element()],
    ['pwa-update-dismiss', element()], ['pwa-status-message', element()]
  ]);
  const windowListeners = new Map();
  const documentListeners = new Map();
  let now = 1_000;
  let updates = 0;
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { addEventListener(name, listener) { windowListeners.set(name, listener); } } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    visibilityState: 'visible',
    addEventListener(name, listener) { documentListeners.set(name, listener); },
    getElementById: (id) => elements.get(id), querySelectorAll: () => []
  } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    onLine: true,
    serviceWorker: { controller: {} }
  } });
  const { PwaManager } = await import('../../js/pwa.js');
  const manager = new PwaManager({ appVersion: '1.2-1', now: () => now, updateCheckInterval: 60_000 });
  manager.registration = { waiting: null, async update() { updates += 1; } };

  await documentListeners.get('visibilitychange')();
  assert.equal(updates, 1);
  await windowListeners.get('pageshow')();
  assert.equal(updates, 1, 'pageshow is throttled after the foreground check');
  now += 60_001;
  await windowListeners.get('pageshow')();
  assert.equal(updates, 2);
  await windowListeners.get('online')();
  assert.equal(updates, 3, 'restored connectivity forces a fresh update check');
});

test('a resumed PWA immediately surfaces an already waiting worker', async () => {
  const elements = new Map([
    ['pwa-update-notice', element()], ['pwa-status-notice', element()], ['pwa-update-action', element()],
    ['pwa-update-dismiss', element()], ['pwa-status-message', element()]
  ]);
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { addEventListener() {} } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    addEventListener() {}, getElementById: (id) => elements.get(id), querySelectorAll: () => []
  } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true, serviceWorker: { controller: {} } } });
  Object.defineProperty(globalThis, 'fetch', { configurable: true, value: async () => ({ ok: true, async json() { return { version: '1.3-1' }; } }) });
  const { PwaManager } = await import('../../js/pwa.js');
  const manager = new PwaManager({ appVersion: '1.2-1' });
  manager.registration = { waiting: {}, async update() { assert.fail('a waiting worker should be shown without another network check'); } };
  await manager.checkForUpdate();
  assert.equal(elements.get('pwa-update-notice').hidden, false);
  assert.equal(manager.waitingVersion, '1.3-1');
});

test('remembered requirement clears only after a fresh compatible catalog', async () => {
  const elements = new Map(['pwa-update-notice', 'pwa-status-notice', 'pwa-update-action', 'pwa-update-dismiss', 'required-update-action', 'required-update-status'].map((id) => [id, element()]));
  const storage = new Map();
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { addEventListener() {} } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { addEventListener() {}, getElementById: (id) => elements.get(id), querySelectorAll: () => [] } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) } });
  const { PwaManager } = await import('../../js/pwa.js');
  let check = async () => { throw new Error('offline'); };
  let cleared = 0;
  const manager = new PwaManager({ appVersion: '1.1', checkRequiredUpdate: () => check(), onRequiredUpdateCleared: () => { cleared++; } });
  manager.requireUpdate('4.99999999-999999');
  assert.equal(await manager.recheckRequiredUpdate(), false);
  assert.equal(manager.requiredUpdate, true);
  assert.ok(storage.has('verses-required-kit'));
  navigator.onLine = false;
  check = async () => { throw new Error('must not fetch offline'); };
  assert.equal(await manager.recheckRequiredUpdate(), false);
  assert.equal(manager.requiredUpdate, true);
  navigator.onLine = true;
  check = async () => true;
  assert.equal(await manager.recheckRequiredUpdate(), true);
  assert.equal(manager.requiredUpdate, false);
  assert.equal(storage.has('verses-required-kit'), false);
  assert.equal(cleared, 1);
});


test('an unmet requirement remains offline but a locally met requirement clears immediately', async () => {
  const elements = new Map(['pwa-update-notice', 'pwa-status-notice', 'pwa-update-action', 'pwa-update-dismiss', 'required-update-action', 'required-update-status'].map((id) => [id, element()]));
  const storage = new Map([['verses-required-kit', '4.99999999-999999']]);
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { addEventListener() {} } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { addEventListener() {}, getElementById: (id) => elements.get(id), querySelectorAll: () => [] } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key) => storage.get(key), removeItem: (key) => storage.delete(key) } });
  const { PwaManager } = await import('../../js/pwa.js');
  const manager = new PwaManager({ appVersion: '1.1' });
  assert.equal(manager.restoreRequiredUpdate(), true);
  assert.ok(storage.has('verses-required-kit'));
  storage.set('verses-required-kit', '4.20200101-000000');
  const updated = new PwaManager({ appVersion: '1.2' });
  assert.equal(updated.restoreRequiredUpdate(), false);
  assert.equal(storage.has('verses-required-kit'), false);
});
