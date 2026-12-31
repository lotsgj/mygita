import { engagementKey, engagementPrefix, historyRowIsOrphan, nextResumeTimestamp, compareResumeTimes, compareHistoryRows, chooseExperiencePosition } from './stage-b-history.js';

const PROFILE_DB_VERSION = 4;
const PROFILE_STORE = 'profiles';
const SETTINGS_STORE = 'settings';
const RESUME_STORE = 'resumePoints';
const DIKSOOCHI_ENGAGEMENT_STORE = 'diksoochiEngagement';

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('The profile database could not be opened.'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('The profile change could not be saved.'));
    transaction.onabort = () => reject(transaction.error || new Error('The profile change was cancelled.'));
  });
}

function openProfileDatabase(databaseName) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, PROFILE_DB_VERSION);
    request.onupgradeneeded = (event) => {
      const database = request.result;
      const transaction = request.transaction;
      if (!database.objectStoreNames.contains(PROFILE_STORE)) {
        database.createObjectStore(PROFILE_STORE, { keyPath: 'pid', autoIncrement: true });
      }
      if (!database.objectStoreNames.contains(SETTINGS_STORE)) {
        database.createObjectStore(SETTINGS_STORE, { keyPath: 'key' });
      }
      if (!database.objectStoreNames.contains(RESUME_STORE)) {
        database.createObjectStore(RESUME_STORE, { keyPath: 'pid' });
      }
      if (!database.objectStoreNames.contains(DIKSOOCHI_ENGAGEMENT_STORE)) {
        const engagement = database.createObjectStore(DIKSOOCHI_ENGAGEMENT_STORE, { keyPath: 'key' });
        engagement.createIndex('pid', 'pid', { unique: false });
      }
      if (event.oldVersion < 3 && database.objectStoreNames.contains(PROFILE_STORE)) {
        const profiles = transaction.objectStore(PROFILE_STORE);
        profiles.openCursor().onsuccess = (event) => {
          const cursor = event.target.result;
          if (!cursor) return;
          const profile = cursor.value;
          const legacyLanguage = profile.language === 'kn' ? 'kn' : 'en';
          profile.interfaceLanguage = profile.interfaceLanguage === 'kn' ? 'kn' : legacyLanguage;
          profile.contentLanguage = profile.contentLanguage === 'kn' ? 'kn' : legacyLanguage;
          delete profile.language;
          cursor.update(profile);
          cursor.continue();
        };
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Local profile storage is unavailable.'));
  });
}

function randomAnalyticsId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function profileKey(pid) {
  if (typeof pid === 'number' && Number.isInteger(pid) && pid > 0) return pid;
  const value = String(pid || '').trim();
  return value || null;
}

function analyticsPid(value) {
  return String(value || '').trim();
}

export function mergeInvitations(existing = [], incoming = []) {
  const byCode = new Map();
  [...existing, ...incoming].forEach((invitation) => {
    const code = String(invitation?.code || '').trim();
    if (code && !byCode.has(code)) byCode.set(code, { ...invitation, code });
  });
  return [...byCode.values()];
}

export class ProfileStore {
  constructor({ databaseName = 'verses-local-profiles', languageModel = () => ({ content: ['en', 'kn'], interface: ['en', 'kn'] }) } = {}) {
    this.databaseName = databaseName;
    this.languageModel = languageModel;
    this.database = null;
  }

  async open() {
    if (!this.database) this.database = await openProfileDatabase(this.databaseName);
    return this;
  }

  async list() {
    await this.open();
    const transaction = this.database.transaction(PROFILE_STORE, 'readonly');
    const profiles = await requestResult(transaction.objectStore(PROFILE_STORE).getAll());
    return profiles.sort((left, right) => String(right.updatedAt || right.createdAt || '').localeCompare(String(left.updatedAt || left.createdAt || '')));
  }

  async get(pid) {
    await this.open();
    const key = profileKey(pid);
    if (key == null) return null;
    const transaction = this.database.transaction(PROFILE_STORE, 'readonly');
    return (await requestResult(transaction.objectStore(PROFILE_STORE).get(key))) || null;
  }

  async attach(input) {
    await this.open();
    const pid = profileKey(input.pid);
    if (typeof pid !== 'string') throw new Error('An attached profile requires a canonical Profile ID.');
    const name = String(input.name || '').trim();
    if (!name) throw new Error('The Profile service did not provide a profile name.');
    const languages = this.languageModel();
    const now = new Date().toISOString();
    const existing = await this.get(pid);
    const profile = {
      ...(existing || {}),
      pid,
      name,
      interfaceLanguage: languages.interface.includes(input.interfaceLanguage) ? input.interfaceLanguage : (existing?.interfaceLanguage || languages.interface[0] || 'en'),
      contentLanguage: languages.content.includes(input.contentLanguage) ? input.contentLanguage : (existing?.contentLanguage || languages.defaultContent || 'en'),
      photo: existing?.photo || '',
      analyticsConsent: existing?.analyticsConsent ?? true,
      analyticsProfileId: existing?.analyticsProfileId || randomAnalyticsId(),
      analyticsPid: analyticsPid(input.analyticsPid) || existing?.analyticsPid || '',
      invitations: mergeInvitations(existing?.invitations, input.invitations),
      profileSource: 'gitajyoti',
      attachedAt: existing?.attachedAt || input.attachedAt || now,
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };
    delete profile.dob;
    delete profile.gender;
    delete profile.language;
    const transaction = this.database.transaction(PROFILE_STORE, 'readwrite');
    transaction.objectStore(PROFILE_STORE).put(profile);
    await transactionDone(transaction);
    return this.get(pid);
  }

  async save(input) {
    await this.open();
    const name = String(input.name || '').trim();
    if (!name) throw new Error('Enter a profile name.');
    const languages = this.languageModel();
    if (!languages.interface.includes(input.interfaceLanguage)) throw new Error('Choose an app language.');
    if (!languages.content.includes(input.contentLanguage)) throw new Error('Choose a preferred content language.');
    const now = new Date().toISOString();
    const existing = input.pid ? await this.get(input.pid) : null;
    const profile = {
      ...(existing || {}),
      name,
      dob: input.dob,
      gender: input.gender || '',
      interfaceLanguage: input.interfaceLanguage,
      contentLanguage: input.contentLanguage,
      photo: input.photo || '',
      analyticsConsent: Boolean(input.analyticsConsent),
      analyticsProfileId: existing?.analyticsProfileId || randomAnalyticsId(),
      createdAt: existing?.createdAt || now,
      updatedAt: now
    };
    delete profile.language;
    if (existing) profile.pid = existing.pid;
    const transaction = this.database.transaction(PROFILE_STORE, 'readwrite');
    const request = transaction.objectStore(PROFILE_STORE).put(profile);
    const pid = await requestResult(request);
    await transactionDone(transaction);
    return this.get(pid);
  }

  async remove(pid) {
    await this.open();
    const key = profileKey(pid);
    if (key == null) return;
    const transaction = this.database.transaction([PROFILE_STORE, SETTINGS_STORE, RESUME_STORE, DIKSOOCHI_ENGAGEMENT_STORE], 'readwrite');
    transaction.objectStore(PROFILE_STORE).delete(key);
    const settings = transaction.objectStore(SETTINGS_STORE);
    const defaultPid = await requestResult(settings.get('defaultPid'));
    if (defaultPid && defaultPid.value === key) settings.delete('defaultPid');
    settings.delete(`journeyView:${key}`);
    settings.delete(`gitaSaraView:${key}`);
    settings.delete(`selectedProduct:${key}`);
    const panelPrefix = `panelLanguages:${key}:`;
    const navigationPrefix = `navigationView:${key}:`;
    const settingsCursor = settings.openCursor();
    settingsCursor.onsuccess = () => {
      const cursor = settingsCursor.result;
      if (!cursor) return;
      if (String(cursor.key).startsWith(panelPrefix) || String(cursor.key).startsWith(navigationPrefix)) cursor.delete();
      cursor.continue();
    };
    transaction.objectStore(RESUME_STORE).delete(key);
    const stageBStore = transaction.objectStore(DIKSOOCHI_ENGAGEMENT_STORE);
    const stageBPrefix = engagementPrefix(key);
    const stageBCursor = stageBStore.openKeyCursor(IDBKeyRange.bound(stageBPrefix, stageBPrefix + '\uffff'));
    stageBCursor.onsuccess = () => { const cursor = stageBCursor.result; if (!cursor) return; stageBStore.delete(cursor.primaryKey); cursor.continue(); };
    const engagement = transaction.objectStore(DIKSOOCHI_ENGAGEMENT_STORE).index('pid');
    const engagementCursor = engagement.openKeyCursor(IDBKeyRange.only(key));
    engagementCursor.onsuccess = () => {
      const cursor = engagementCursor.result;
      if (!cursor) return;
      transaction.objectStore(DIKSOOCHI_ENGAGEMENT_STORE).delete(cursor.primaryKey);
      cursor.continue();
    };
    await transactionDone(transaction);
  }

  async getResume(pid) {
    await this.open();
    const key = profileKey(pid);
    if (key == null) return null;
    const transaction = this.database.transaction(RESUME_STORE, 'readonly');
    return (await requestResult(transaction.objectStore(RESUME_STORE).get(key))) || null;
  }

  async getExperienceResume(pid, experience, product = '', book = '') {
    return chooseExperiencePosition(await this.getResume(pid), String(product || ''), String(book || ''), String(experience || ''));
  }

  async saveResume(resume) {
    await this.open();
    const pid = profileKey(resume.pid);
    if (pid == null) throw new Error('A resume point requires a profile ID.');
    const transaction = this.database.transaction(RESUME_STORE, 'readwrite');
    const store = transaction.objectStore(RESUME_STORE);
    const existing = await requestResult(store.get(pid));
    const record = {
      ...(existing || {}),
      pid,
      view: resume.view === 'experience' ? 'experience' : 'home',
      language: String(resume.language || this.languageModel().defaultContent || 'en'),
      savedAt: resume.savedAt || new Date().toISOString(),
      experiences: { ...(existing?.experiences || {}) },
      products: { ...(existing?.products || {}) }
    };
    if (record.view === 'experience') {
      record.experience = String(resume.experience || '');
      record.product = String(resume.product || '');
      record.sid = String(resume.sid || '');
      if (!record.experience || !record.sid) throw new Error('An experience resume point requires an experience and SID.');
      record.experiences[record.experience] = {
        sid: record.sid,
        language: record.language,
        savedAt: record.savedAt
      };
      if (record.product) {
        const productRecord = record.products[record.product] || { experiences: {} };
        productRecord.experiences = { ...(productRecord.experiences || {}), [record.experience]: {
          sid: record.sid,
          language: record.language,
          savedAt: record.savedAt
        } };
        productRecord.lastExperience = { experience: record.experience, sid: record.sid, language: record.language, savedAt: record.savedAt };
        record.products[record.product] = productRecord;
      }
      record.lastExperience = {
        product: record.product,
        experience: record.experience,
        sid: record.sid,
        language: record.language,
        savedAt: record.savedAt
      };
    } else {
      if (!record.lastExperience && existing?.view === 'experience' && existing.experience && existing.sid) {
        record.lastExperience = {
          experience: existing.experience,
          sid: existing.sid,
          language: String(existing.language || this.languageModel().defaultContent || 'en'),
          savedAt: existing.savedAt
        };
      }
      delete record.experience;
      delete record.sid;
      delete record.product;
    }
    store.put(record);
    await transactionDone(transaction);
    return record;
  }

  async saveStageBResume(resume) {
    await this.open();
    const pid = profileKey(resume.pid);
    if (pid == null) throw new Error('A resume point requires a profile ID.');
    const transaction = this.database.transaction([PROFILE_STORE, RESUME_STORE], 'readwrite');
    const profile = await requestResult(transaction.objectStore(PROFILE_STORE).get(pid));
    if (!profile || profile.createdAt !== resume.profileCreatedAt) {
      transaction.abort(); throw new Error('The profile has changed on this device.');
    }
    const store = transaction.objectStore(RESUME_STORE);
    const record = (await requestResult(store.get(pid))) || { pid };
    const previous = record.s25b || {};
    const savedAt = nextResumeTimestamp(resume.savedAt, [record.savedAt, record.lastExperience?.savedAt].filter(Boolean).sort().at(-1));
    const s25b = { ...previous, lastView: { value: resume.view === 'experience' ? 'experience' : 'home', savedAt } };
    if (resume.view === 'experience') {
      const { product, book, experience, sid } = resume;
      if (!product || !book || !experience || !sid) { transaction.abort(); throw new Error('A resume point requires product, book, experience and SID.'); }
      const position = { product, book, experience, sid, language: resume.language || 'en', savedAt };
      const positions = structuredClone(previous.positions || {});
      positions[product] ||= {}; positions[product][book] ||= {}; positions[product][book][experience] = { sid, language: position.language, savedAt };
      const selected = structuredClone(previous.selected || {});
      const selection = selected[product] || { experiences: {} };
      selection.book = book; selection.experiences = { ...(selection.experiences || {}), [book]: experience }; selected[product] = selection;
      s25b.last = position; s25b.positions = positions; s25b.selected = selected;
    }
    record.s25b = s25b; store.put(record); await transactionDone(transaction); return record;
  }

  async recordStageBEngagement(input) {
    await this.open();
    const pid = profileKey(input.pid);
    if (pid == null || !input.product || !input.book || !input.experience || !input.sid || !input.chapter) return;
    const transaction = this.database.transaction([PROFILE_STORE, DIKSOOCHI_ENGAGEMENT_STORE], 'readwrite');
    const profile = await requestResult(transaction.objectStore(PROFILE_STORE).get(pid));
    if (!profile || profile.createdAt !== input.profileCreatedAt) { transaction.abort(); throw new Error('The profile has changed on this device.'); }
    const store = transaction.objectStore(DIKSOOCHI_ENGAGEMENT_STORE);
    const key = engagementKey(pid, input.product, input.book, input.experience, input.sid);
    const previous = await requestResult(store.get(key));
    const existing = previous && !historyRowIsOrphan(previous, profile) ? previous : null;
    const row = {
      ...(existing || {}), key, profileId: pid, profileCreatedAt: profile.createdAt,
      productId: input.product, bookId: input.book, experienceId: input.experience,
      sid: input.sid, chapter: input.chapter,
      firstMeaningfulAt: existing?.firstMeaningfulAt || input.occurredAt,
      lastMeaningfulAt: input.occurredAt,
      meaningfulVisitCount: (existing?.meaningfulVisitCount || 0) + (input.seconds === 10 ? 1 : 0),
      maxEngagementSeconds: Math.max(existing?.maxEngagementSeconds || 0, input.seconds)
    };
    store.put(row); await transactionDone(transaction); return row;
  }

  async getStageBHistory(pid) {
    await this.open();
    const key = profileKey(pid); if (key == null) return [];
    const transaction = this.database.transaction([PROFILE_STORE, DIKSOOCHI_ENGAGEMENT_STORE], 'readonly');
    const profile = await requestResult(transaction.objectStore(PROFILE_STORE).get(key));
    if (!profile) return [];
    const store = transaction.objectStore(DIKSOOCHI_ENGAGEMENT_STORE);
    const prefix = engagementPrefix(key);
    const [oldRows, newRows] = await Promise.all([
      requestResult(store.index('pid').getAll(key)),
      requestResult(store.getAll(IDBKeyRange.bound(prefix, prefix + '\uffff')))
    ]);
    return [...oldRows.map((row) => ({ ...row, legacy: true })), ...newRows.filter((row) => !historyRowIsOrphan(row, profile))]
      .filter((row) => row.meaningfulVisitCount > 0 || row.maxEngagementSeconds >= 10)
      .map((row) => ({ ...row, count: Number(row.meaningfulVisitCount || (row.maxEngagementSeconds >= 10 ? 1 : 0)) }))
      .sort(compareHistoryRows);
  }

  async getStageBSummary(pid, productId) {
    const rows = await this.getStageBHistory(pid);
    const selected = rows.filter((row) => !row.legacy && row.productId === productId);
    return {
      hasRows: rows.length > 0,
      chapters: new Set(selected.map((row) => JSON.stringify([row.bookId, row.chapter]))).size,
      shlokas: new Set(selected.map((row) => JSON.stringify([row.bookId, row.sid]))).size
    };
  }

  async cleanupStageBHistory() {
    await this.open();
    const transaction = this.database.transaction([PROFILE_STORE, DIKSOOCHI_ENGAGEMENT_STORE], 'readwrite');
    const profiles = transaction.objectStore(PROFILE_STORE);
    const store = transaction.objectStore(DIKSOOCHI_ENGAGEMENT_STORE);
    const prefix = 's25b:eng:'; let deleted = 0;
    const request = store.openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
    request.onsuccess = () => {
      const cursor = request.result; if (!cursor) return;
      const profileRequest = profiles.get(cursor.value.profileId);
      profileRequest.onsuccess = () => { if (historyRowIsOrphan(cursor.value, profileRequest.result)) { cursor.delete(); deleted++; } cursor.continue(); };
    };
    await transactionDone(transaction); return deleted;
  }

  async defaultPid() {
    await this.open();
    const transaction = this.database.transaction(SETTINGS_STORE, 'readonly');
    const setting = await requestResult(transaction.objectStore(SETTINGS_STORE).get('defaultPid'));
    return setting?.value ?? null;
  }

  async setDefaultPid(pid) {
    await this.open();
    const transaction = this.database.transaction(SETTINGS_STORE, 'readwrite');
    const store = transaction.objectStore(SETTINGS_STORE);
    if (pid == null) store.delete('defaultPid');
    else {
      const key = profileKey(pid);
      if (key != null) store.put({ key: 'defaultPid', value: key });
    }
    await transactionDone(transaction);
  }

  async getSelectedProduct(pid) {
    await this.open();
    const key = profileKey(pid);
    if (key == null) return null;
    const transaction = this.database.transaction(SETTINGS_STORE, 'readonly');
    const setting = await requestResult(transaction.objectStore(SETTINGS_STORE).get(`selectedProduct:${key}`));
    return typeof setting?.value === 'string' ? setting.value : null;
  }

  async setSelectedProduct(pid, productId) {
    await this.open();
    const key = profileKey(pid);
    if (key == null || !productId) return;
    const transaction = this.database.transaction(SETTINGS_STORE, 'readwrite');
    transaction.objectStore(SETTINGS_STORE).put({ key: `selectedProduct:${key}`, value: String(productId) });
    await transactionDone(transaction);
  }

  async getPanelLanguages(pid, productId, experienceId) {
    await this.open();
    const key = `panelLanguages:${profileKey(pid)}:${String(productId)}:${String(experienceId)}`;
    const transaction = this.database.transaction(SETTINGS_STORE, 'readonly');
    const setting = await requestResult(transaction.objectStore(SETTINGS_STORE).get(key));
    return setting?.value && typeof setting.value === 'object' ? { ...setting.value } : {};
  }

  async setPanelLanguages(pid, productId, experienceId, value) {
    await this.open();
    const key = `panelLanguages:${profileKey(pid)}:${String(productId)}:${String(experienceId)}`;
    const transaction = this.database.transaction(SETTINGS_STORE, 'readwrite');
    const store = transaction.objectStore(SETTINGS_STORE);
    if (!value || !Object.keys(value).length) store.delete(key);
    else store.put({ key, value: { ...value } });
    await transactionDone(transaction);
  }

  async getNavigationView(pid, productId, bookId, experienceId) {
    await this.open();
    const key = `navigationView:${profileKey(pid)}:${JSON.stringify([productId, bookId, experienceId])}`;
    const transaction = this.database.transaction(SETTINGS_STORE, 'readonly');
    return (await requestResult(transaction.objectStore(SETTINGS_STORE).get(key)))?.value || null;
  }

  async setNavigationView(pid, productId, bookId, experienceId, viewId) {
    await this.open();
    const key = `navigationView:${profileKey(pid)}:${JSON.stringify([productId, bookId, experienceId])}`;
    const transaction = this.database.transaction(SETTINGS_STORE, 'readwrite');
    transaction.objectStore(SETTINGS_STORE).put({ key, value: String(viewId) });
    await transactionDone(transaction);
  }

  async getJourneyView(pid) {
    await this.open();
    const key = profileKey(pid);
    if (key == null) return null;
    const transaction = this.database.transaction(SETTINGS_STORE, 'readonly');
    const setting = await requestResult(transaction.objectStore(SETTINGS_STORE).get(`journeyView:${key}`));
    return ['cards', 'table'].includes(setting?.value) ? setting.value : null;
  }

  async setJourneyView(pid, view) {
    await this.open();
    const key = profileKey(pid);
    if (key == null || !['cards', 'table'].includes(view)) return;
    const transaction = this.database.transaction(SETTINGS_STORE, 'readwrite');
    transaction.objectStore(SETTINGS_STORE).put({ key: `journeyView:${key}`, value: view });
    await transactionDone(transaction);
  }

  async getGitaSaraView(pid) {
    await this.open();
    const key = profileKey(pid);
    if (key == null) return null;
    const transaction = this.database.transaction(SETTINGS_STORE, 'readonly');
    const setting = await requestResult(transaction.objectStore(SETTINGS_STORE).get(`gitaSaraView:${key}`));
    return ['two_panel', 'three_panel'].includes(setting?.value) ? setting.value : null;
  }

  async setGitaSaraView(pid, view) {
    await this.open();
    const key = profileKey(pid);
    if (key == null || !['two_panel', 'three_panel'].includes(view)) return;
    const transaction = this.database.transaction(SETTINGS_STORE, 'readwrite');
    transaction.objectStore(SETTINGS_STORE).put({ key: `gitaSaraView:${key}`, value: view });
    await transactionDone(transaction);
  }

  async recordDiksoochiEngagement({ pid, experience, sid, chapter, seconds, occurredAt }) {
    await this.open();
    const profileId = profileKey(pid);
    if (profileId == null || !experience || !sid || !chapter) return;
    const key = `${profileId}:${experience}:${sid}`;
    const transaction = this.database.transaction(DIKSOOCHI_ENGAGEMENT_STORE, 'readwrite');
    const store = transaction.objectStore(DIKSOOCHI_ENGAGEMENT_STORE);
    const existing = await requestResult(store.get(key));
    store.put({
      ...(existing || {}), key, pid: profileId, experience, sid, chapter,
      firstMeaningfulAt: existing?.firstMeaningfulAt || occurredAt,
      lastMeaningfulAt: occurredAt,
      meaningfulVisitCount: (existing?.meaningfulVisitCount || 0) + (seconds === 10 ? 1 : 0),
      maxEngagementSeconds: Math.max(existing?.maxEngagementSeconds || 0, seconds)
    });
    await transactionDone(transaction);
  }

  async getDiksoochiSummary(pid) {
    await this.open();
    const transaction = this.database.transaction(DIKSOOCHI_ENGAGEMENT_STORE, 'readonly');
    const rows = await requestResult(transaction.objectStore(DIKSOOCHI_ENGAGEMENT_STORE).index('pid').getAll(profileKey(pid)));
    const meaningful = rows.filter((row) => row.meaningfulVisitCount > 0 || row.maxEngagementSeconds >= 10);
    return {
      chapters: new Set(meaningful.map((row) => row.chapter)).size,
      shlokas: new Set(meaningful.map((row) => row.sid)).size
    };
  }

  async getDiksoochiDetails(pid) {
    await this.open();
    const transaction = this.database.transaction(DIKSOOCHI_ENGAGEMENT_STORE, 'readonly');
    const rows = await requestResult(transaction.objectStore(DIKSOOCHI_ENGAGEMENT_STORE).index('pid').getAll(profileKey(pid)));
    const bySid = new Map();
    rows.filter((row) => row.meaningfulVisitCount > 0 || row.maxEngagementSeconds >= 10).forEach((row) => {
      const existing = bySid.get(row.sid) || { sid: row.sid, chapter: row.chapter, count: 0 };
      existing.count += Number(row.meaningfulVisitCount || (row.maxEngagementSeconds >= 10 ? 1 : 0));
      bySid.set(row.sid, existing);
    });
    return Array.from(bySid.values()).sort((left, right) => {
      const chapterDifference = Number(left.chapter) - Number(right.chapter);
      if (chapterDifference) return chapterDifference;
      const order = (value) => value === 'B' ? -1 : value === 'E' ? Number.MAX_SAFE_INTEGER : Number(value);
      return order(left.sid.split('.').pop()) - order(right.sid.split('.').pop());
    });
  }
}

export async function resizeProfilePhoto(file) {
  if (!file) return '';
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file for the profile photo.');
  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('The selected photo could not be read.'));
    reader.readAsDataURL(file);
  });
  const image = await new Promise((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error('The selected photo is not a supported image.'));
    element.src = source;
  });
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  const scale = Math.max(size / image.width, size / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  context.drawImage(image, (size - width) / 2, (size - height) / 2, width, height);
  return canvas.toDataURL('image/jpeg', .82);
}
