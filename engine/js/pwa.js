import { CONTENT_KIT_V4_VERSION } from './content-kit-v4-version.js';
import { compareContentKitVersions } from './media-contract.js';

const UPDATE_CHECK_INTERVAL_MS = 60_000;

export class PwaManager {
  constructor({ appVersion, namespace = 'verses', onEvent = () => {}, onInstalled = () => {}, now = () => Date.now(), updateCheckInterval = UPDATE_CHECK_INTERVAL_MS, checkRequiredUpdate = null, onRequiredUpdateCleared = () => {} }) {
    this.appVersion = appVersion;
    this.registration = null;
    this.installPrompt = null;
    this.reloading = false;
    this.onEvent = onEvent;
    this.onInstalled = onInstalled;
    this.namespace = namespace;
    this.waitingVersion = '';
    this.notifiedVersion = '';
    this.now = now;
    this.updateCheckInterval = updateCheckInterval;
    this.lastUpdateCheckAt = 0;
    this.updateCheckPromise = null;
    this.requiredUpdate = false;
    this.checkRequiredUpdate = checkRequiredUpdate;
    this.onRequiredUpdateCleared = onRequiredUpdateCleared;
    this.requiredUpdateCheckPromise = null;
    this.updateNotice = document.getElementById('pwa-update-notice');
    this.statusNotice = document.getElementById('pwa-status-notice');
    this.installButtons = Array.from(document.querySelectorAll('[data-install]'));
    this.bind();
  }

  bind() {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.installPrompt = event;
      this.installButtons.forEach((button) => { button.hidden = false; });
    });
    window.addEventListener('appinstalled', () => {
      this.installPrompt = null;
      this.installButtons.forEach((button) => { button.hidden = true; });
    });
    window.addEventListener('pageshow', () => this.checkForUpdate());
    window.addEventListener('online', () => { this.renderRequiredUpdate(); this.recheckRequiredUpdate(); return this.checkForUpdate({ force: true }); });
    window.addEventListener('offline', () => this.renderRequiredUpdate());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.checkForUpdate();
    });
    this.installButtons.forEach((button) => button.addEventListener('click', () => this.install()));
    document.getElementById('pwa-update-action').addEventListener('click', () => this.applyUpdate());
    document.getElementById('required-update-action')?.addEventListener('click', () => this.retryRequiredUpdate());
    document.getElementById('pwa-update-dismiss').addEventListener('click', () => {
      this.updateNotice.hidden = true;
      this.onEvent('pwa_update_dismissed', { fromVersion: this.appVersion, toVersion: this.waitingVersion || null });
    });
  }

  async start() {
    if (this.appVersion === 'dev' || !('serviceWorker' in navigator)) return;
    this.completePendingUpdate();
    try {
      this.registration = await navigator.serviceWorker.register('service-worker.js', { scope: './', updateViaCache: 'none' });
      if (this.registration.waiting && navigator.serviceWorker.controller) this.showUpdate();
      this.registration.addEventListener('updatefound', () => {
        const worker = this.registration.installing;
        worker?.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) this.showUpdate();
          if (worker.state === 'redundant') this.onEvent('pwa_update_failed', { fromVersion: this.appVersion, stage: 'installation' });
        });
      });
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (this.reloading) return;
        this.reloading = true;
        location.reload();
      });
      await this.checkForUpdate({ force: true });
    } catch (error) {
      this.onEvent('pwa_update_failed', { fromVersion: this.appVersion, stage: 'registration', reason: error?.name || 'error' });
      // The regular online player remains available if PWA setup is unsupported or interrupted.
    }
  }

  requireUpdate(minimumKitVersion) {
    this.requiredUpdate = true;
    try { localStorage.setItem(`${this.namespace}-required-kit`, minimumKitVersion); } catch (_) {}
    this.renderRequiredUpdate();
    this.checkForUpdate({ force: true });
  }

  restoreRequiredUpdate() {
    try {
      const minimum = localStorage.getItem(`${this.namespace}-required-kit`);
      if (!minimum) return false;
      if (compareContentKitVersions(minimum, CONTENT_KIT_V4_VERSION) <= 0) { localStorage.removeItem(`${this.namespace}-required-kit`); this.requiredUpdate = false; return false; }
      this.requiredUpdate = true;
      this.renderRequiredUpdate();
      return true;
    } catch (_) { return false; }
  }

  async recheckRequiredUpdate() {
    if (!this.requiredUpdate || navigator.onLine === false || !this.checkRequiredUpdate) return false;
    if (this.requiredUpdateCheckPromise) return this.requiredUpdateCheckPromise;
    this.requiredUpdateCheckPromise = (async () => {
      try {
        if (await this.checkRequiredUpdate() !== true) return false;
        try { localStorage.removeItem(`${this.namespace}-required-kit`); } catch (_) { return false; }
        this.requiredUpdate = false;
        this.onRequiredUpdateCleared();
        return true;
      } catch (_) { return false; }
      finally { this.requiredUpdateCheckPromise = null; }
    })();
    return this.requiredUpdateCheckPromise;
  }

  renderRequiredUpdate(message = '') {
    const status = document.getElementById('required-update-status');
    if (status && this.requiredUpdate) status.textContent = navigator.onLine === false ? 'Connect to the internet to update.' : message;
  }

  async retryRequiredUpdate() {
    if (navigator.onLine === false) { this.renderRequiredUpdate(); return; }
    if (await this.recheckRequiredUpdate()) return;
    await this.checkForUpdate({ force: true });
    if (this.registration?.waiting) this.applyUpdate();
    else this.renderRequiredUpdate('Update is not ready yet. Please try again.');
  }

  async checkForUpdate({ force = false } = {}) {
    if (!this.registration || !navigator.onLine) return;
    if (this.registration.waiting && navigator.serviceWorker.controller) {
      await this.showUpdate();
      return;
    }
    const checkedAt = this.now();
    if (!force && this.lastUpdateCheckAt && checkedAt - this.lastUpdateCheckAt < this.updateCheckInterval) return;
    if (this.updateCheckPromise) return this.updateCheckPromise;
    this.lastUpdateCheckAt = checkedAt;
    this.updateCheckPromise = (async () => {
      try {
        await this.registration.update();
        if (this.registration.waiting && navigator.serviceWorker.controller) await this.showUpdate();
      } catch (error) {
        this.onEvent('pwa_update_failed', { fromVersion: this.appVersion, stage: 'update-check', reason: error?.name || 'error' });
      } finally {
        this.updateCheckPromise = null;
      }
    })();
    return this.updateCheckPromise;
  }

  async resolveWaitingVersion() {
    try {
      const response = await fetch(`data/app-version.json?update=${Date.now()}`, { cache: 'no-store' });
      if (response.ok) {
        const version = String((await response.json()).version || '');
        return version === this.appVersion ? '' : version;
      }
    } catch (_) {}
    return '';
  }

  async showUpdate() {
    this.waitingVersion = await this.resolveWaitingVersion();
    this.updateNotice.hidden = false;
    const identity = this.waitingVersion || 'waiting-worker';
    if (this.notifiedVersion !== identity) {
      this.notifiedVersion = identity;
      this.onEvent('pwa_update_available', { fromVersion: this.appVersion, toVersion: this.waitingVersion || null });
    }
  }

  applyUpdate() {
    const worker = this.registration?.waiting;
    if (!worker) return;
    const marker = { fromVersion: this.appVersion, toVersion: this.waitingVersion || null, acceptedAt: new Date().toISOString() };
    try { sessionStorage.setItem(`${this.namespace}-pending-update`, JSON.stringify(marker)); } catch (_) {}
    this.onEvent('pwa_update_accepted', marker);
    document.getElementById('pwa-update-action').disabled = true;
    worker.postMessage({ type: 'SKIP_WAITING' });
  }

  completePendingUpdate() {
    let marker = null;
    try {
      marker = JSON.parse(sessionStorage.getItem(`${this.namespace}-pending-update`) || 'null');
      sessionStorage.removeItem(`${this.namespace}-pending-update`);
    } catch (_) {}
    if (!marker) return;
    const details = { fromVersion: marker.fromVersion || null, toVersion: this.appVersion, result: 'completed' };
    this.onEvent('pwa_update_completed', details);
    Promise.resolve(this.onInstalled(this.appVersion)).catch(() => {});
  }

  async install() {
    if (!this.installPrompt) return;
    const prompt = this.installPrompt;
    this.installPrompt = null;
    this.installButtons.forEach((button) => { button.hidden = true; });
    await prompt.prompt();
    await prompt.userChoice;
  }

  showStatus(message) {
    document.getElementById('pwa-status-message').textContent = message;
    this.statusNotice.hidden = false;
    clearTimeout(this.statusTimer);
    this.statusTimer = setTimeout(() => { this.statusNotice.hidden = true; }, 5000);
  }
}
