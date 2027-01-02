import { setCollectionRoot, parseCollectionTable } from './collection-data.js';
import { CollectionSource, CollectionSourceRequiredError, CollectionSourceSupersededError } from './collection-source.js';
import { MediaFolderStore, directoryPermission } from '../media-folder-store.js';
import { ProfileStore } from '../profile-store.js';
import { ProfileUI } from '../profile-ui.js';
import { ProfileRepository } from '../profile-repository.js';
import { normalizeProfileId } from '../profile-api-provider.js';
import { EventBus } from '../events/event-bus.js';
import { ResumeAdapter } from '../events/resume-adapter.js';
import { DiksoochiAdapter } from '../events/diksoochi-adapter.js';
import { ClarityAdapter } from '../events/clarity-adapter.js';
import { GoogleAnalyticsAdapter } from '../events/google-analytics-adapter.js';
import { SentryAdapter } from '../events/sentry-adapter.js';
import { profileAnalyticsContext } from '../events/profile-analytics.js';
import { PwaManager } from '../pwa.js';
import { readStageAProductConfiguration, readCachedStageAProductConfiguration, compareStageAStructure, compareStageAExperienceConfigurations } from '../stage-a-reader.js';
import { projectMediaCatalog, materializeMediaProducts } from '../stage-b-catalog.js';
import { verifyFreshCompatibleCatalog } from '../media-source.js';
import { AudioPlayer } from './audio-player.js';
import { configureExperiences, getExperience, availableExperiences, makeExperience } from './renderers/registry.js';
import { AboutDialog } from '../shared/about-dialog.js';
import { I18n } from '../i18n/i18n.js';
import { VersionHistoryStore } from '../version-history.js';
import { distribution, setDistribution } from '../distribution.js';
import { resolvePanelLanguages, languageLabel, normalizePanels } from '../language-model.js';
import { splitReference, createVerseReference } from './verse-reference.js';
import { chooseContinue, chooseLastView, legacyExperienceLocation } from '../stage-b-history.js';
import { readNavigationModel, selectNavigationState, stepNavigationSid } from './navigation-views.js';

const state = {
  dataset: null,
  index: 0,
  language: 'en',
  renderer: null,
  eventsBound: false,
  overlayOpener: null,
  activeProfile: null,
  profileSelectionMode: 'initial',
  profileReturnView: 'diksoochi',
  locationSource: null,
  experienceResumes: new Map(),
  journeyDataset: null,
  journeyView: null,
  expandedJourneySid: null,
  focusedJourneySid: null,
  journeyReturnView: 'diksoochi',
  journeyReturnFocus: 'journey-details-button',
  pendingLocalDestination: null,
  appMetadata: { version: 'dev' }
  ,collectionId: null,
  activeProductId: null,
  panelLanguageOverrides: {},
  panelLanguages: {},
  navigationModel: null,
  navigationViewId: null
};

const params = new URLSearchParams(location.search);
let play = params.get('play');
let requestedSid = params.get('sid');
let requestedLanguage = params.get('lang');
let requestedCollection = params.get('book') || params.get('collection');
let requestedProduct = params.get('product');
const explicitLocationRequested = params.has('play') || params.has('sid') || params.has('lang') || params.has('product');
const appVersion = document.querySelector('meta[name="app-version"]')?.content || 'dev';
const clarityProjectId = document.querySelector('meta[name="clarity-project-id"]')?.content || '';
const gaMeasurementId = document.querySelector('meta[name="ga-measurement-id"]')?.content || '';
let appConfig = globalThis.__MYGITA_APP__ || {};
let products = Array.isArray(globalThis.__MYGITA_PRODUCTS__) && globalThis.__MYGITA_PRODUCTS__.length
  ? globalThis.__MYGITA_PRODUCTS__
  : [{ id: distribution().id, path: '', config: distribution(), data: globalThis.__VERSES_DATA_HANDLE__, files: globalThis.__VERSES_DATA_FILES__, metadata: { en: { name: distribution().name, shortName: distribution().shortName || distribution().name, description: distribution().description || '' } } }];
const initialProduct = products.find((product) => product.id === requestedProduct && product.config)
  || products.find((product) => product.id === globalThis.__MYGITA_ACTIVE_PRODUCT__ && product.config)
  || products.find((product) => product.id === appConfig.defaultProduct && product.config)
  || products.find((product) => product.config);
state.activeProductId = initialProduct.id;
setDistribution(initialProduct.config || distribution());
setCollectionRoot(initialProduct.collectionRoot || 'data/collections');
const collectionSource = new CollectionSource({
  version: appVersion,
  media: appConfig.media,
  productTextReader: globalThis.__MYGITA_PRODUCT_TEXT__ ? (url) => {
    const productText = globalThis.__MYGITA_PRODUCT_TEXT__?.[state.activeProductId] || {};
    const key = String(url || '').replace(/^\.\//, '');
    if (!Object.hasOwn(productText, key)) throw new Error(`The product configuration is missing ${key}.`);
    return productText[key];
  } : null,
  productMediaResolver: globalThis.__MYGITA_PRODUCT_BASES__ ? (value) => {
    const base = globalThis.__MYGITA_PRODUCT_BASES__?.[state.activeProductId];
    const productBase = new URL(base || '.', location.href);
    return new URL(String(value || '').replace(/^\.\//, ''), productBase).href;
  } : null,
  bookForExperience: (experienceId, collectionId = '') => {
    const experience = distribution().experiences.find((entry) => entry.id === experienceId) || {};
    if (collectionId && (!experience.bookIds?.length || experience.bookIds.includes(collectionId))) return collectionId;
    return experience.bookId || experience.bookIds?.[0] || '';
  }
});
if (initialProduct.data || globalThis.__VERSES_DATA_HANDLE__) collectionSource.selectDirectory(initialProduct.data || globalThis.__VERSES_DATA_HANDLE__);
else if (initialProduct.files || globalThis.__VERSES_DATA_FILES__) collectionSource.selectFiles(initialProduct.files || globalThis.__VERSES_DATA_FILES__);
function mergedTranslations(productTranslations = {}) {
  const languages = new Set([...Object.keys(productTranslations || {}), ...Object.keys(appConfig.translations || {})]);
  return Object.fromEntries([...languages].map((language) => [language, {
    ...Object.fromEntries(Object.entries(productTranslations?.[language] || {}).filter(([key]) => !['loading.title', 'data.title', 'data.description', 'profile.contentLanguage', 'validation.contentLanguage'].includes(key))),
    ...(appConfig.translations?.[language] || {})
  }]));
}
const i18n = new I18n('en', mergedTranslations(distribution().translations));
const translate = (key, fallback, values = {}) => i18n.t(key, values) === key ? fallback : i18n.t(key, values);

configureExperiences(distribution());
const profileStore = new ProfileStore({ databaseName: appConfig.databaseName || distribution().databaseName, languageModel: () => distribution().languages });
const profileRepository = new ProfileRepository({ store: profileStore, provider: globalThis.__MYGITA_PROFILE_API__, languageModel: () => distribution().languages });
const platformId = appConfig.id || distribution().id;
const versionHistoryStore = new VersionHistoryStore({ databaseName: `${platformId}-version-history` });
const mediaFolderStore = new MediaFolderStore({ databaseName: `${platformId}-local-media` });
let rememberedMediaFolder = null;
let mediaSelectionRequest = 0;
let experienceLoadRequest = 0;
let savedOpenRequest = 0;
function invalidateSavedOpen() {
  savedOpenRequest += 1;
  document.querySelectorAll('.saved-open-busy').forEach((node) => { node.removeAttribute('aria-busy'); node.classList.remove('saved-open-busy'); });
}
let stageBHistoryCleanupScheduled = false;
const MEDIA_CHECK_KEY = `${platformId}-last-media-check`;
let mediaCheckPromise = null;
const eventBus = new EventBus({
  appVersion,
  contextProvider: () => ({
    distribution: distribution().id,
    online: navigator.onLine,
    displayMode: matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser'
  })
});
const localEventIdentity = { profileProvider: () => state.activeProfile, locationProvider: () => ({ product: state.activeProductId, book: state.dataset?.contentSource?.bookId || state.collectionId || '' }) };
eventBus.subscribe(new ResumeAdapter({ store: profileStore, ...localEventIdentity }));
eventBus.subscribe(new DiksoochiAdapter({ store: profileStore, ...localEventIdentity }));
const clarityAdapter = new ClarityAdapter({ projectId: clarityProjectId });
const googleAnalyticsAdapter = new GoogleAnalyticsAdapter({ measurementId: gaMeasurementId });
eventBus.subscribe(clarityAdapter);
eventBus.subscribe(googleAnalyticsAdapter);
eventBus.subscribe(new SentryAdapter());
clarityAdapter.initialize({ appVersion, displayMode: matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser' });
googleAnalyticsAdapter.initialize({ appVersion, displayMode: matchMedia('(display-mode: standalone)').matches ? 'standalone' : 'browser' });
const pwa = new PwaManager({
  appVersion,
  namespace: platformId,
  onEvent: (name, details) => emitEvent(name, { details, profile: state.activeProfile }),
  onInstalled: (version) => versionHistoryStore.recordInstalled(version),
  checkRequiredUpdate: () => verifyFreshCompatibleCatalog({ rootUrl: appConfig.media?.remoteRoot, catalogPath: appConfig.media?.catalog }),
  onRequiredUpdateCleared: () => location.reload()
});
const aboutDialog = new AboutDialog({ version: appVersion, translate, historyStore: versionHistoryStore, branding: appConfig.branding || distribution().branding });
const profileUI = new ProfileUI({
  store: profileStore,
  repository: profileRepository,
  onSelected: selectProfile,
  onCreated: createProfile,
  onChanged: handleProfileChange,
  translate,
  onInterfaceLanguagePreview: setInterfaceLanguage,
  languageModel: () => distribution().languages,
  products: () => products
});
buildLanguageOptions();

function setInterfaceLanguage(language) {
  i18n.setLanguage(language);
  const snapshot = collectionSource.mediaSource?.productConfiguration;
  if (snapshot) applyMediaProjection(snapshot).catch((error) => console.warn('Media product configuration unavailable:', error));
  aboutDialog.refresh();
  if (state.dataset && state.renderer) {
    buildChapterList();
    render({ trackLocation: false });
    syncFullscreenUi();
  }
}

const audioPlayer = new AudioPlayer({
  audio: document.getElementById('audio'),
  playButton: document.getElementById('play-button'),
  playIcon: document.getElementById('play-icon'),
  pauseIcon: document.getElementById('pause-icon'),
  seek: document.getElementById('audio-seek'),
  time: document.getElementById('audio-time'),
  onError: () => pwa.showStatus(navigator.onLine ? i18n.t('audio.onlineError') : i18n.t('audio.offlineError')),
  onEvent: (name) => emitEvent(name, { context: verseContext() }),
  translate
});

const swipe = { active: false, x: 0, y: 0, startedAt: 0 };
let engagementTimer = null;

function verseContext(row = currentRow()) {
  if (!row) return {};
  return { experience: play, sid: row.sid, chapter: row.cid, language: state.language };
}

function emitEvent(name, { context = {}, details = {}, profile = state.activeProfile } = {}) {
  return eventBus.emit(name, {
    profileId: profile?.pid ?? null,
    anonymousProfileId: profile?.analyticsProfileId || null,
    context: { ...profileAnalyticsContext(profile), ...context },
    details
  });
}

function syncAnalyticsIdentity(profile) {
  const analyticsPid = profile?.analyticsConsent ? profile.analyticsPid : '';
  clarityAdapter.setProfileIdentity(analyticsPid);
  googleAnalyticsAdapter.setProfileIdentity(analyticsPid);
}

function showMediaConnectionPrompt(source) {
  const list = document.getElementById('experience-list'); list.replaceChildren();
  const message = document.createElement('p'); message.textContent = i18n.t('media.firstOffline');
  const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = i18n.t('media.tryAgain');
  retry.addEventListener('click', () => { stageAInspections.delete(source); scheduleStageAInspection(); });
  list.append(message, retry); document.getElementById('product-list').replaceChildren(); document.getElementById('book-list').replaceChildren();
  document.getElementById('continue-journey-link').hidden = true;
}

const stageAInspections = new WeakMap();
const mediaBookSelection = new Map();
let mediaSavedSelections = {};
let mediaResumeRecord = null;
let mediaProjection = null;
async function applyMediaProjection(snapshot, { force = false } = {}) {
  const language = i18n.language || state.activeProfile?.interfaceLanguage || 'en';
  const graph = await projectMediaCatalog(snapshot, { language });
  const source = collectionSource.mediaSource;
  await Promise.all(graph.flatMap((product) => product.books.flatMap((book) => book.experiences.map(async (entry) => {
    if (!entry.card_image_url) return;
    try {
      const hash = snapshot.catalog.product_config.card_image_hashes?.[entry.card_image_url];
      if (hash && source?.fileHashes) source.fileHashes.set(entry.card_image_url, hash);
      entry.cardImage = await source.resolveMedia(entry.card_image_url);
    } catch (_) { entry.cardImage = ''; }
  }))));
  if (!graph.length) {
    mediaProjection = { graph: [], products: [] };
    if (!play) { document.getElementById('product-list').replaceChildren(); document.getElementById('book-list').replaceChildren(); document.getElementById('experience-list').replaceChildren(); document.getElementById('continue-journey-link').hidden = true; }
    return;
  }
  const next = materializeMediaProducts(graph, products, { language });
  if (!force && play && state.dataset) { mediaProjection = { graph, products: next }; return; }
  mediaProjection = { graph, products: next };
  products = next;
  if (!products.some((product) => product.id === state.activeProductId)) state.activeProductId = products[0].id;
  const current = activeProduct();
  if (!current?.config) return;
  setDistribution(current.config);
  configureExperiences(distribution());
  renderProductPills(); renderBookPills(); renderExperienceCards();
}
function mediaBookSelectionKey(productId) { return `${String(state.activeProfile?.pid || '')}:${String(productId || '')}`; }
function selectedMediaBook(product = activeProduct()) {
  const books = product?.books || [];
  const selected = mediaBookSelection.get(mediaBookSelectionKey(product?.id));
  return books.find((book) => book.id === selected) || books.find((book) => book.id === mediaProjection?.graph.find((entry) => entry.id === product?.id)?.defaultExperience?.bookId) || books[0] || null;
}
function renderBookPills() {
  const list = document.getElementById('book-list');
  const product = activeProduct(); const books = product?.books || []; const selected = selectedMediaBook(product);
  list.replaceChildren(...books.map((book) => {
    const node = document.createElement(books.length === 1 ? 'span' : 'button');
    node.className = 'product-pill'; node.textContent = book.name;
    if (books.length > 1) { node.type = 'button'; node.dataset.bookId = book.id; node.setAttribute('aria-pressed', String(book.id === selected?.id)); }
    return node;
  }));
}

function scheduleStageAInspection(bookId = '') {
  const source = collectionSource.mediaSource;
  if (!source) return;
  let inspection = stageAInspections.get(source);
  if (!inspection) {
    inspection = { books: new Set(), promise: null };
    inspection.promise = new Promise((resolve) => requestAnimationFrame(() => setTimeout(async () => {
      let storage = null; try { storage = globalThis.localStorage; } catch (_) {}
      const key = `${platformId}-stage-a-config:${source.label}`;
      try {
        const cached = await readCachedStageAProductConfiguration({ source, storage, cacheKey: key });
        const result = cached || await readStageAProductConfiguration({ source, storage, cacheKey: key });
        const parity = result.snapshot?.catalog?.product_config?.schema_version === 1 ? compareStageAStructure(result.snapshot, products) : [];
        globalThis.__MYGITA_STAGE_A_DIAGNOSTICS__ = { status: result.status, parity };
        if (result.error || parity.length) console.warn('Media product configuration diagnostic:', result.error?.message || parity);
        if (result.snapshot && source === collectionSource.mediaSource) await applyMediaProjection(result.snapshot);
        if (!result.snapshot && result.status !== 'legacy' && !play && source === collectionSource.mediaSource) {
          showMediaConnectionPrompt(source);
        } else if (result.snapshot) document.getElementById('continue-journey-link').hidden = false;
        inspection.complete = true; inspection.result = result;
        resolve(result);
        if (cached && source === collectionSource.mediaSource) {
          checkForMediaUpdates();
        }
        if ((result.snapshot || result.status === 'legacy') && !play && state.activeProfile && visibleView() === 'diksoochi') setTimeout(() => startRequestedExperience(), 0);
      } catch (error) {
        if (error?.code === 'KIT_UPDATE_REQUIRED') { pwa.requireUpdate(error.minimumKitVersion); showOnly('required-update'); }
        else console.warn('Media product configuration unavailable:', error);
        resolve(null);
      }
    }, 0)));
    stageAInspections.set(source, inspection);
  }
  if (!bookId || inspection.books.has(bookId)) return;
  inspection.books.add(bookId);
  inspection.promise.then((result) => {
    if (!result?.snapshot || result.status !== 'fresh' || result.snapshot.catalog.product_config.schema_version !== 1) return;
    requestAnimationFrame(() => setTimeout(async () => {
      const readAppText = async (product, path) => {
        if (!product.path || location.protocol === 'file:') return '';
        const response = await fetch(`products/${product.path}/${path}`, { cache: 'default' });
        if (!response.ok) throw new Error(`App configuration unavailable: ${path}`);
        return response.text();
      };
      const details = await compareStageAExperienceConfigurations({ snapshot: result.snapshot, products, source, readAppText, bookId });
      const current = globalThis.__MYGITA_STAGE_A_DIAGNOSTICS__;
      if (current) { current.parity.push(...details); current.checkedBooks ||= []; current.checkedBooks.push(bookId); }
      if (details.length) console.warn('Media experience configuration diagnostic:', details);
    }, 0));
  });
}
function showOnly(id) {
  if (pwa.requiredUpdate) id = 'required-update';
  ['profile-setup', 'profile-selection', 'diksoochi', 'journey-details', 'loading', 'error', 'data-chooser', 'required-update', 'app'].forEach((name) => {
    document.getElementById(name).hidden = name !== id;
  });
  if (id === 'diksoochi' && !stageBHistoryCleanupScheduled) {
    stageBHistoryCleanupScheduled = true;
    setTimeout(() => profileStore.cleanupStageBHistory().catch(() => {}), 0);
  }
  if (id === 'diksoochi' || id === 'app') scheduleStageAInspection(id === 'app' ? (state.dataset?.contentSource?.bookId || state.collectionId || '') : '');
}

function visibleView() {
  return ['profile-selection', 'diksoochi', 'journey-details', 'loading', 'error', 'data-chooser', 'app'].find((id) => !document.getElementById(id).hidden) || 'diksoochi';
}

function oneLine(value) {
  return String(value || '').replace(/\s+/g, ' ').trim() || '—';
}

function setJourneyView(view, { save = true } = {}) {
  state.journeyView = view === 'cards' ? 'cards' : 'table';
  document.getElementById('journey-cards').hidden = state.journeyView !== 'cards';
  document.getElementById('journey-table-wrap').hidden = state.journeyView !== 'table';
  document.querySelectorAll('[data-journey-view]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.journeyView === state.journeyView));
  });
  syncJourneyInteraction();
  if (save && state.activeProfile) profileStore.setJourneyView(state.activeProfile.pid, state.journeyView);
}

function journeyItems() {
  const selector = state.journeyView === 'cards' ? '#journey-cards .journey-card' : '#journey-table-body .journey-table-row';
  return Array.from(document.querySelectorAll(selector));
}

function syncJourneyInteraction({ focus = false } = {}) {
  const items = journeyItems();
  if (!items.length) return;
  if (!items.some((item) => item.dataset.journeyKey === state.focusedJourneySid)) state.focusedJourneySid = items[0].dataset.journeyKey;
  document.querySelectorAll('[data-journey-sid]').forEach((item) => {
    const expanded = item.dataset.journeyKey === state.expandedJourneySid;
    item.setAttribute('aria-expanded', String(expanded));
    item.tabIndex = item.dataset.journeyKey === state.focusedJourneySid && items.includes(item) ? 0 : -1;
  });
  document.querySelectorAll('[data-journey-detail]').forEach((detail) => {
    detail.hidden = detail.dataset.journeyDetail !== state.expandedJourneySid;
  });
  if (focus) items.find((item) => item.dataset.journeyKey === state.focusedJourneySid)?.focus();
}

function toggleJourneyItem(sid) {
  state.focusedJourneySid = sid;
  state.expandedJourneySid = state.expandedJourneySid === sid ? null : sid;
  syncJourneyInteraction({ focus: true });
  if (state.expandedJourneySid) loadJourneyText(state.expandedJourneySid);
}

function moveJourneyFocus(key) {
  const items = journeyItems();
  if (!items.length) return;
  const current = Math.max(0, items.findIndex((item) => item.dataset.journeyKey === state.focusedJourneySid));
  let next = current;
  if (key === 'Home') next = 0;
  else if (key === 'End') next = items.length - 1;
  else if (state.journeyView === 'table' && key === 'ArrowUp') next = Math.max(0, current - 1);
  else if (state.journeyView === 'table' && key === 'ArrowDown') next = Math.min(items.length - 1, current + 1);
  else if (state.journeyView === 'cards') {
    const columns = items.filter((item) => Math.abs(item.getBoundingClientRect().top - items[0].getBoundingClientRect().top) < 2).length || 1;
    if (key === 'ArrowLeft') next = Math.max(0, current - 1);
    else if (key === 'ArrowRight') next = Math.min(items.length - 1, current + 1);
    else if (key === 'ArrowUp') next = Math.max(0, current - columns);
    else if (key === 'ArrowDown') next = Math.min(items.length - 1, current + columns);
  }
  state.focusedJourneySid = items[next].dataset.journeyKey;
  syncJourneyInteraction({ focus: true });
}

function handleJourneyKeydown(event) {
  if (event.target.closest('[data-journey-open]')) return false;
  const item = event.target.closest('[data-journey-sid]');
  if ((event.key === 'Enter' || event.key === ' ') && item) {
    event.preventDefault();
    toggleJourneyItem(item.dataset.journeyKey);
    return true;
  }
  if (item && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
    if (state.journeyView === 'table' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return true;
    event.preventDefault();
    moveJourneyFocus(event.key);
    return true;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    if (state.expandedJourneySid) {
      state.expandedJourneySid = null;
      syncJourneyInteraction({ focus: true });
    } else {
      returnFromJourney();
    }
    return true;
  }
  return false;
}

function returnFromJourney() {
  invalidateSavedOpen();
  state.expandedJourneySid = null;
  const target = state.journeyReturnView === 'app' && state.dataset ? 'app' : 'diksoochi';
  showOnly(target);
  requestAnimationFrame(() => document.getElementById(state.journeyReturnFocus)?.focus());
}

function createJourneyOpenIcon(key) {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'journey-open-icon'; button.dataset.journeyOpen = key;
  button.setAttribute('aria-label', i18n.t('diksoochi.openVerse')); button.title = i18n.t('diksoochi.openVerse');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M5 12h13m-5-5 5 5-5 5'); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor'); path.setAttribute('stroke-width', '2'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
  svg.append(path); button.append(svg); return button;
}

function renderJourneyDetails(rows) {
  const cards = document.getElementById('journey-cards');
  const table = document.getElementById('journey-table-body');
  cards.textContent = ''; table.textContent = '';
  state.journeyRows = new Map(rows.map((row) => [row.key, row]));
  const unknown = i18n.t('diksoochi.notRecorded');
  rows.forEach((row, index) => {
    const productEntry = products.find((item) => item.id === row.productId);
    const product = row.productId ? (productEntry ? productLabel(productEntry, i18n.language).name : row.productId) : unknown;
    const book = row.bookId ? (productEntry?.books?.find((entry) => entry.id === row.bookId)?.name || row.bookId) : unknown;
    const experienceId = row.experienceId || row.experience || '';
    const definition = products.find((item) => item.id === row.productId)?.config?.experiences?.find((item) => item.id === experienceId);
    const experience = definition?.label || experienceId || unknown;
    const date = row.lastMeaningfulAt ? new Date(row.lastMeaningfulAt) : null;
    const activity = date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(i18n.language) : unknown;
    const card = document.createElement('article'); card.className = 'journey-card';
    card.dataset.journeySid = row.sid; card.dataset.journeyKey = row.key;
    card.setAttribute('role', 'button'); card.setAttribute('aria-label', `${row.sid}, ${i18n.t('diksoochi.count')} ${row.count}`);
    const detailId = `journey-card-detail-${index}`; card.setAttribute('aria-controls', detailId);
    const head = document.createElement('div'); head.className = 'journey-card-head';
    const sid = document.createElement('strong'); sid.textContent = row.sid;
    const count = document.createElement('span'); count.className = 'journey-count'; count.textContent = String(row.count);
    const indicator = document.createElement('i'); indicator.className = 'journey-chevron'; indicator.setAttribute('aria-hidden', 'true'); head.append(sid, count, indicator);
    const identity = document.createElement('p'); identity.className = 'journey-line journey-identity'; identity.textContent = `${product} · ${book} · ${experience} · ${activity}`;
    const detail = document.createElement('div'); detail.className = 'journey-expanded'; detail.id = detailId; detail.dataset.journeyDetail = row.key; detail.hidden = true;
    const text = document.createElement('p'); text.className = 'journey-expanded-shloka'; text.lang = 'sa'; text.textContent = '—'; detail.append(text);
    const meaning = document.createElement('p'); meaning.className = 'journey-expanded-meaning'; meaning.textContent = '—'; detail.append(meaning, createJourneyOpenIcon(row.key));
    card.append(head, identity, detail); cards.append(card);
    const tr = document.createElement('tr'); tr.className = 'journey-table-row'; tr.dataset.journeySid = row.sid; tr.dataset.journeyKey = row.key; tr.tabIndex = -1;
    const tableDetailId = `journey-table-detail-${index}`; tr.setAttribute('aria-controls', tableDetailId);
    [row.sid, product, book, experience, activity, String(row.count)].forEach((value, column) => { const cell = document.createElement(column ? 'td' : 'th'); cell.textContent = value; if (!column) cell.scope = 'row'; tr.append(cell); });
    const detailRow = document.createElement('tr'); detailRow.className = 'journey-table-detail'; detailRow.id = tableDetailId; detailRow.dataset.journeyDetail = row.key; detailRow.hidden = true;
    const cell = document.createElement('td'); cell.colSpan = 6; const full = document.createElement('p'); full.className = 'journey-expanded-shloka'; full.lang = 'sa'; full.textContent = '—';
    const tableMeaning = document.createElement('p'); tableMeaning.className = 'journey-expanded-meaning'; tableMeaning.textContent = '—';
    cell.append(full, tableMeaning, createJourneyOpenIcon(row.key)); detailRow.append(cell); table.append(tr, detailRow);
  });
}

async function loadJourneyText(key) {
  const row = state.journeyRows?.get(key);
  const book = row?.bookId || (row?.legacy ? legacyExperienceLocation(row.experience)?.book : null);
  if (!book) return;
  const setText = (source, meaning = '', unavailable = false, meaningLanguage = 'en') => {
    document.querySelectorAll('[data-journey-detail]').forEach((detail) => {
      if (detail.dataset.journeyDetail !== key) return;
      const text = detail.querySelector('.journey-expanded-shloka');
      text.textContent = unavailable ? i18n.t('diksoochi.contentUnavailable') : (source?.verse || '—');
      const meaningNode = detail.querySelector('.journey-expanded-meaning');
      meaningNode.textContent = meaning || '—'; meaningNode.lang = meaningLanguage;
      detail.querySelector('.verse-source-reference')?.remove();
      const reference = createVerseReference(source?.reference); if (reference) text.before(reference);
    });
  };
  if (!collectionSource.mediaSource) { setText(null, '', true); return; }
  try {
    const manifest = await collectionSource.mediaSource.loadBook(book);
    const masters = manifest.runtime_view?.verses?.masters || {};
    if (!masters.sa) throw new Error('Verse text unavailable');
    const readRow = async (path) => parseCollectionTable(await collectionSource.mediaSource.readText(path), null, 'verse master').rows.find((item) => item.sid === row.sid);
    const verse = await readRow(masters.sa);
    if (!verse) throw new Error('Verse unavailable');
    const preferred = state.activeProfile?.contentLanguage || 'en';
    let meaning = ''; let meaningLanguage = preferred;
    for (const language of [...new Set([preferred, 'en'])]) {
      if (!masters[language]) continue;
      try { meaning = (await readRow(masters[language]))?.meaning?.trim() || ''; } catch (_) { /* Try English without hiding the Sanskrit. */ }
      if (meaning) { meaningLanguage = language; break; }
    }
    setText(splitReference(verse.shloka), meaning, false, meaningLanguage);
  } catch (_) { setText(null, '', true); }
}

async function openJourneyDetails() {
  invalidateSavedOpen();
  const origin = visibleView();
  if (origin === 'app' || origin === 'diksoochi') {
    state.journeyReturnView = origin;
    state.journeyReturnFocus = origin === 'app' ? 'menu-button' : 'journey-details-button';
  }
  if (origin === 'app') {
    setMenuOpen(false);
    audioPlayer.pause();
    await applyPendingMediaProjection();
  }
  showOnly('loading');
  try {
    const [allRows, savedView] = await Promise.all([
      profileStore.getStageBHistory(state.activeProfile.pid),
      profileStore.getJourneyView(state.activeProfile.pid)
    ]);
    const rows = allRows.filter((row) => row.legacy || row.productId === state.activeProductId);
    state.expandedJourneySid = null;
    state.focusedJourneySid = rows[0]?.key || null;
    renderJourneyDetails(rows);
    setJourneyView(savedView || (matchMedia('(max-width: 700px)').matches ? 'cards' : 'table'), { save: false });
    showOnly('journey-details');
  } catch (error) {
    showError(error.message || i18n.t('error.title'));
  }
}

function syncHomeCollectionSource() {
  const section = document.getElementById('home-collections');
  section.hidden = location.protocol !== 'file:';
  if (section.hidden) return;
  const ready = collectionSource.isReady;
  const remembered = Boolean(rememberedMediaFolder?.handle);
  document.getElementById('home-collections-title').textContent = i18n.t(ready ? 'collections.readyTitle' : 'collections.title');
  document.getElementById('home-collections-message').textContent = ready
    ? i18n.t('collections.readyMessage', { name: collectionSource.label })
    : i18n.t('collections.message');
  document.getElementById('home-collections-button').textContent = i18n.t(ready ? 'collections.change' : (remembered ? 'collections.reconnect' : 'collections.load'));
  document.getElementById('home-collections-change-button').hidden = ready || !remembered;
  document.getElementById('home-collections-change-button').textContent = i18n.t('collections.changeFolder');
  document.getElementById('home-collections-forget-button').hidden = !remembered;
  document.getElementById('home-collections-forget-button').textContent = i18n.t('collections.forget');
  if (!ready && remembered) {
    document.getElementById('home-collections-title').textContent = i18n.t('collections.rememberedTitle');
    document.getElementById('home-collections-message').textContent = i18n.t('collections.rememberedMessage', { name: rememberedMediaFolder.label || rememberedMediaFolder.handle.name || 'media' });
  }
  document.getElementById('home-collections-error').textContent = '';
  document.querySelectorAll('#continue-journey-link, [data-experience-card]').forEach((link) => {
    const canQueue = link.id === 'continue-journey-link' && link.dataset.savedPosition === 'true';
    link.classList.toggle('needs-collections', !ready && !canQueue);
    link.setAttribute('aria-disabled', String(!ready && !canQueue));
  });
}

function experienceText(experience, field, fallback = '') {
  const key = experience[field + 'Key'];
  return key ? i18n.t(key) : String(experience[field] || fallback);
}

function cssUrl(value) {
  if (!value) return 'none';
  const source = String(value);
  const resolved = /^(?:blob:|data:)/.test(source) ? source : new URL(source, document.baseURI).href;
  return `url(${JSON.stringify(resolved)})`;
}

function applyPlatformBranding(config = appConfig) {
  const branding = config.branding || {};
  const name = config.name || 'MyGita';
  document.title = name;
  document.querySelectorAll('[data-app-name]').forEach((element) => { element.textContent = name; });
  document.querySelectorAll('[data-app-name-aria]').forEach((element) => { element.setAttribute('aria-label', name); });
  document.querySelectorAll('[data-brand-image="flute"]').forEach((image) => { image.src = branding.fluteImage || ''; });
  document.querySelectorAll('[data-brand-icon]').forEach((link) => { link.href = branding.icon192 || ''; });
  document.querySelectorAll('[data-brand-apple-icon]').forEach((link) => { link.href = branding.appleTouchIcon || ''; });
}

function activeProduct() {
  return products.find((product) => product.id === state.activeProductId) || products[0];
}

function renderProductPills() {
  const list = document.getElementById('product-list');
  if (!list) return;
  list.replaceChildren(...products.map((product) => {
    const button = document.createElement('button');
    const label = productLabel(product, state.activeProfile?.interfaceLanguage || i18n.language || 'en');
    button.type = 'button';
    button.className = 'product-pill';
    button.dataset.productId = product.id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(product.id === state.activeProductId));
    button.disabled = Boolean(product.error || !product.config);
    button.title = product.error || label.description || label.name;
    button.textContent = label.name;
    return button;
  }));
}

function experienceForBook(id, bookId = '') {
  const base = getExperience(id);
  const item = activeProduct()?.books?.find((book) => book.id === bookId)?.experiences.find((entry) => entry.id === id);
  if (!base || !item) return base;
  return makeExperience({ ...base, ...item, panels: base.panels });
}

function renderExperienceCards() {
  const selected = selectedMediaBook();
  const allowed = selected ? new Set(selected.experiences.map((item) => item.id)) : null;
  document.getElementById('experience-list').replaceChildren(...availableExperiences().filter(([id]) => !allowed || allowed.has(id)).map(([id, experience]) => {
    const mediaExperience = selected?.experiences.find((item) => item.id === id);
    if (mediaExperience) experience = { ...experience, ...mediaExperience, kickerKey: '', noteKey: '', descriptionKey: '', featuresKey: '' };
    const link = document.createElement('a');
    link.className = `experience-link ${experience.cardClass || ''}`.trim();
    link.id = id + '-link';
    link.dataset.experienceCard = id;
    link.href = `?product=${encodeURIComponent(state.activeProductId)}&play=${encodeURIComponent(id)}${selected ? `&book=${encodeURIComponent(selected.id)}&collection=${encodeURIComponent(selected.id)}` : ''}`;
    link.style.setProperty('--experience-card-image', cssUrl(experience.cardImage));
    const kicker = document.createElement('small');
    kicker.textContent = experienceText(experience, 'kicker');
    const title = document.createElement('strong');
    title.textContent = experience.label;
    const note = document.createElement('span');
    note.textContent = experienceText(experience, 'note');
    const more = document.createElement('i');
    more.setAttribute('aria-hidden', 'true');
    more.textContent = '＋';
    link.append(kicker, title, note, more);
    return link;
  }));
}

function activateDistribution(input) {
  const configured = setDistribution(input);
  i18n.setOverrides(mergedTranslations(configured.translations));
  configureExperiences(configured);
  applyPlatformBranding();
  i18n.apply();
  aboutDialog.setBranding(appConfig.branding || {});
  renderExperienceCards();
  renderProductPills();
  renderBookPills();
  buildLanguageOptions();
  return configured;
}

function buildLanguageOptions() {
  const container = document.getElementById('language-options');
  if (!container) return;
  const model = distribution().languages;
  container.replaceChildren(...model.content.map((language) => {
    const button = document.createElement('button');
    button.className = 'language-option'; button.type = 'button'; button.dataset.language = language;
    button.textContent = languageLabel(model, language);
    return button;
  }));
}

function activateProduct(productId, { updateUrl = true, preserveSavedOpen = false } = {}) {
  if (!preserveSavedOpen) invalidateSavedOpen();
  const product = products.find((entry) => entry.id === productId);
  if (!product || !product.config) return null;
  state.dataset?.release?.();
  state.dataset = null;
  state.experienceResumes.clear();
  state.renderer?.destroy?.();
  state.renderer = null;
  collectionSource.clear();
  state.activeProductId = product.id;
  globalThis.__MYGITA_ACTIVE_PRODUCT__ = product.id;
  setCollectionRoot(product.collectionRoot || 'data/collections');
  if (product.data) collectionSource.selectDirectory(product.data);
  else if (product.files) collectionSource.selectFiles(product.files);
  activateDistribution(product.config);
  play = null;
  requestedSid = null;
  requestedCollection = null;
  requestedProduct = product.id;
  if (state.activeProfile) profileStore.setSelectedProduct(state.activeProfile.pid, product.id).catch(() => {});
  if (updateUrl) {
    const url = new URL(location.href);
    url.searchParams.set('product', product.id);
    url.searchParams.delete('play');
    url.searchParams.delete('sid');
    url.searchParams.delete('collection');
    url.searchParams.delete('book');
    history.replaceState({}, '', url);
  }
  syncHomeCollectionSource();
  closeHomeExperienceDetail();
  return product;
}

async function distributionFromDirectory(handle) {
  const file = await handle.getFileHandle('distribution.json');
  return JSON.parse(await (await file.getFile()).text());
}

async function distributionFromFiles(fileList) {
  const file = Array.from(fileList || []).find((entry) => /(^|\/)distribution\.json$/.test(entry.webkitRelativePath || entry.name));
  if (!file) throw new Error('The selected data folder is missing distribution.json.');
  return JSON.parse(await file.text());
}

function requestLocalCollections() {
  showOnly('diksoochi');
  syncHomeCollectionSource();
  const section = document.getElementById('home-collections');
  section.scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.getElementById('home-collections-button').focus({ preventScroll: true });
}

async function openHomeExperience(link) {
  if (link.dataset.unsupported === 'true') { await pwa.checkForUpdate({ force: true }); if (pwa.registration?.waiting) pwa.applyUpdate(); else pwa.showStatus(i18n.t('navigation.updateRequired')); return; }
  invalidateSavedOpen();
  if (link.id === 'continue-journey-link' && link.dataset.savedPosition === 'true') {
    const intent = savedOpenRequest; const profileId = state.activeProfile.pid;
    const position = chooseContinue(await profileStore.getResume(profileId));
    if (intent !== savedOpenRequest || state.activeProfile?.pid !== profileId) return;
    if (position) return openSavedPosition(position, { busyTarget: link });
  }
  if (collectionSource.requiresSelection) return requestLocalCollections();
  const destination = new URL(link.href, location.href);
  const destinationProduct = destination.searchParams.get('product');
  if (destinationProduct && destinationProduct !== state.activeProductId) activateProduct(destinationProduct, { updateUrl: false });
  play = destination.searchParams.get('play');
  requestedSid = destination.searchParams.get('sid');
  requestedCollection = destination.searchParams.get('book') || destination.searchParams.get('collection');
  requestedLanguage = destination.searchParams.get('lang');
  history.replaceState(null, '', destination);
  startRequestedExperience();
}

async function useSelectedCollections(fileList) {
  const request = ++mediaSelectionRequest;
  const error = document.getElementById('home-collections-error');
  const section = document.getElementById('home-collections');
  error.textContent = '';
  section.setAttribute('aria-busy', 'true');
  try {
    await collectionSource.selectMediaFiles(fileList);
    mediaProjection = null;
    if (request !== mediaSelectionRequest) return false;
    state.journeyDataset = null;
    if (!state.pendingLocalDestination) await collectionSource.loadExperience(distribution().journeyExperience);
    if (request !== mediaSelectionRequest) return false;
    syncHomeCollectionSource();
    if (state.pendingLocalDestination) {
      await resumePendingLocalDestination();
      return true;
    }
    await startRequestedExperience();
    return true;
  } catch (failure) {
    if (request !== mediaSelectionRequest || failure instanceof CollectionSourceSupersededError) return false;
    collectionSource.clear({ releaseMedia: true });
    syncHomeCollectionSource();
    error.textContent = failure.message || i18n.t('collections.invalid');
  } finally {
    if (request === mediaSelectionRequest) section.setAttribute('aria-busy', 'false');
  }
}

async function useSelectedCollectionsDirectory(handle, { remember = true } = {}) {
  const request = ++mediaSelectionRequest;
  const error = document.getElementById('home-collections-error');
  const section = document.getElementById('home-collections');
  error.textContent = '';
  section.setAttribute('aria-busy', 'true');
  try {
    await collectionSource.selectMediaDirectory(handle);
    mediaProjection = null;
    if (request !== mediaSelectionRequest) return false;
    state.journeyDataset = null;
    if (!state.pendingLocalDestination) await collectionSource.loadExperience(distribution().journeyExperience);
    if (request !== mediaSelectionRequest) return false;
    syncHomeCollectionSource();
    if (state.pendingLocalDestination) {
      await resumePendingLocalDestination();
      if (remember) {
        try { rememberedMediaFolder = await mediaFolderStore.remember(handle); } catch (_) { rememberedMediaFolder = null; }
      }
      syncHomeCollectionSource();
      return true;
    }
    await startRequestedExperience();
    if (remember) {
      try { rememberedMediaFolder = await mediaFolderStore.remember(handle); } catch (_) { rememberedMediaFolder = null; }
    }
    syncHomeCollectionSource();
    return true;
  } catch (failure) {
    if (request !== mediaSelectionRequest || failure instanceof CollectionSourceSupersededError) return false;
    collectionSource.clear({ releaseMedia: true });
    syncHomeCollectionSource();
    error.textContent = failure.message || i18n.t('collections.invalid');
    return false;
  } finally {
    if (request === mediaSelectionRequest) section.setAttribute('aria-busy', 'false');
  }
}

async function chooseHomeCollections() {
  if (typeof window.showDirectoryPicker !== 'function') {
    document.getElementById('home-collections-input').click();
    return;
  }
  if (rememberedMediaFolder?.handle && collectionSource.requiresSelection) {
    try {
      const permission = await directoryPermission(rememberedMediaFolder.handle, { request: true });
      if (permission !== 'granted') throw new Error(i18n.t('collections.permission'));
      await useSelectedCollectionsDirectory(rememberedMediaFolder.handle, { remember: false });
    } catch (error) {
      if (error?.name !== 'AbortError') document.getElementById('home-collections-error').textContent = error.message || i18n.t('collections.invalid');
    }
    return;
  }
  return chooseDifferentMediaFolder();
}

async function chooseDifferentMediaFolder() {
  if (typeof window.showDirectoryPicker !== 'function') {
    document.getElementById('home-collections-input').click();
    return;
  }
  const previous = rememberedMediaFolder?.handle || null;
  try {
    const handle = await window.showDirectoryPicker({ id: 'mygita-media', mode: 'read' });
    const selected = await useSelectedCollectionsDirectory(handle);
    if (!selected && previous) {
      try {
        await collectionSource.selectMediaDirectory(previous);
        syncHomeCollectionSource();
      } catch (_) {}
    }
  } catch (error) {
    if (error?.name !== 'AbortError') document.getElementById('home-collections-error').textContent = error.message || i18n.t('collections.invalid');
  }
}

async function forgetRememberedMediaFolder() {
  try { await mediaFolderStore.forget(); } catch (_) {}
  rememberedMediaFolder = null;
  collectionSource.clear({ releaseMedia: true });
  state.dataset?.release?.();
  state.dataset = null;
  state.journeyDataset = null;
  syncHomeCollectionSource();
}

async function restoreRememberedMediaFolder() {
  if (location.protocol !== 'file:' || typeof window.showDirectoryPicker !== 'function') return;
  try {
    const saved = await mediaFolderStore.get();
    if (!saved?.handle || saved.handle.kind !== 'directory') return;
    rememberedMediaFolder = saved;
    if (await directoryPermission(saved.handle) === 'granted') {
      await collectionSource.selectMediaDirectory(saved.handle);
    }
  } catch (_) {
    rememberedMediaFolder = null;
  }
}

function updateProfileUrl() {
  const next = new URL(location.href);
  next.searchParams.delete('pid');
  history.replaceState(null, '', next);
}

async function activateProfile(profile) {
  invalidateSavedOpen();
  if (state.activeProfile?.pid !== profile.pid) state.experienceResumes.clear();
  state.activeProfile = profile;
  syncAnalyticsIdentity(profile);
  setInterfaceLanguage(profile.interfaceLanguage);
  updateProfileUrl();
  await profileUI.renderPills(profile);
}

async function selectProfile(profile) {
  await activateProfile(profile);
  emitEvent(state.profileSelectionMode === 'initial' ? 'profile_selected' : 'profile_switched');
  await openProfileLocation(profile, { honorExplicit: state.profileSelectionMode === 'initial' });
}

async function createProfile(profile, { attached = false } = {}) {
  await activateProfile(profile);
  if (attached) await profileStore.setDefaultPid(profile.pid);
  emitEvent('profile_created', { details: { source: attached ? 'gitajyoti_attachment' : 'local' } });
  if (explicitLocationRequested && play) { state.locationSource = 'deep_link'; return startRequestedExperience(); }
  goToExperienceSelection(profile, { source: 'profile_created' });
}

async function handleProfileChange(profile, options = {}) {
  if (options.edit) return openProfileForm(profile);
  if (options.setup) return openProfileForm();
  if (options.deletedPid) {
    if (state.activeProfile?.pid === options.deletedPid) await activateProfile(options.remaining[0]);
    await profileUI.showSelection({ switching: true });
    return showOnly('profile-selection');
  }
  if (!profile) return;
  await activateProfile(profile);
  emitEvent('profile_updated');
  if (state.profileReturnView === 'profile-selection') {
    await profileUI.showSelection({ switching: true });
    return showOnly('profile-selection');
  }
  if (state.profileReturnView === 'journey-details') return openJourneyDetails();
  if (state.dataset && state.profileReturnView === 'app') {
    showOnly('app');
    state.language = distribution().languages.content.includes(requestedLanguage) ? requestedLanguage : profile.contentLanguage;
    state.panelLanguageOverrides = await profileStore.getPanelLanguages(profile.pid, state.activeProductId, play).catch(() => ({}));
    render();
  } else {
    play = null;
    requestedSid = null;
    await startRequestedExperience();
  }
}

function goToExperienceSelection(profile = state.activeProfile, { source = 'home', track = true } = {}) {
  invalidateSavedOpen();
  play = null;
  requestedSid = null;
  requestedLanguage = profile?.contentLanguage || 'en';
  const home = new URL(location.href);
  home.searchParams.delete('play');
  home.searchParams.delete('sid');
  home.searchParams.set('view', 'diksoochi');
  if (requestedLanguage && requestedLanguage !== distribution().languages.defaultContent) home.searchParams.set('lang', requestedLanguage);
  else home.searchParams.delete('lang');
  home.searchParams.delete('pid');
  history.replaceState(null, '', home);
  if (track && profile) {
    emitEvent('home_opened', {
      profile,
      context: { product: state.activeProductId, language: requestedLanguage },
      details: { source }
    });
  }
  startRequestedExperience();
}

function chooseSavedBook(books) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog'); dialog.className = 'status-card'; dialog.setAttribute('aria-label', i18n.t('diksoochi.chooseBook'));
    const title = document.createElement('h2'); title.textContent = i18n.t('diksoochi.chooseBook'); dialog.append(title);
    const finish = (book) => { dialog.close(); dialog.remove(); resolve(book); };
    for (const book of books) { const button = document.createElement('button'); button.type = 'button'; button.className = 'retry-button'; button.dataset.bookId = book; button.textContent = products.flatMap((product) => product.books || []).find((entry) => entry.id === book)?.name || book.replaceAll('-', ' '); button.addEventListener('click', () => finish(book)); dialog.append(button); }
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'retry-button'; cancel.textContent = i18n.t('common.cancel'); cancel.addEventListener('click', () => finish(null)); dialog.append(cancel);
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(null); }); document.body.append(dialog); dialog.showModal();
  });
}

function isolatedDestinationSource(product, book) {
  const collectionRoot = product.collectionRoot || 'data/collections';
  const dataRoot = collectionRoot.replace(/\/collections$/, '');
  const productPrefix = product.path ? `products/${product.path}/` : '';
  const productTextReader = async (url) => {
    const key = String(url).replace(/^\.\//, '');
    const marker = key.indexOf('/data/experiences/');
    const relative = marker >= 0 ? key.slice(marker + 1) : (productPrefix && key.startsWith(productPrefix) ? key.slice(productPrefix.length) : key);
    const bundled = globalThis.__MYGITA_PRODUCT_TEXT__?.[product.id];
    if (bundled && Object.hasOwn(bundled, relative)) return bundled[relative];
    if (location.protocol === 'file:') return collectionSource.productText(relative);
    const resolved = relative.startsWith('data/') ? `${dataRoot}/${relative.slice(5)}` : key;
    const response = await fetch(new URL(resolved, document.baseURI));
    if (!response.ok) throw new Error(`Could not load ${relative} (HTTP ${response.status}).`);
    return response.text();
  };
  const staged = new CollectionSource({ protocol: location.protocol, version: appVersion, bookForExperience: () => book, productTextReader,
    productMediaResolver: (value) => new URL(productPrefix + String(value).replace(/^\.\//, ''), document.baseURI).href });
  staged.mediaSource = collectionSource.mediaSource;
  return staged;
}

async function resumePendingLocalDestination() {
  const pending = state.pendingLocalDestination;
  if (!pending) return false;
  state.pendingLocalDestination = null;
  if (pending.savedPosition) return openSavedPosition(pending.savedPosition);
  if (pending.product && pending.product !== state.activeProductId) activateProduct(pending.product, { updateUrl: false });
  ({ play, requestedSid, requestedLanguage, requestedCollection } = pending);
  await startRequestedExperience(); return true;
}

async function openSavedPosition(position, { askBook = true, startup = false, busyTarget = null } = {}) {
  const request = ++savedOpenRequest;
  const profileId = state.activeProfile?.pid;
  const profileCreatedAt = state.activeProfile?.createdAt;
  const current = () => request === savedOpenRequest && state.activeProfile?.pid === profileId
    && state.activeProfile?.createdAt === profileCreatedAt;
  const busy = busyTarget ? [...document.querySelectorAll('[data-journey-open]')].filter((node) => node.dataset.journeyOpen === busyTarget.dataset?.journeyOpen) : [];
  if (busyTarget && !busy.length) busy.push(busyTarget);
  busy.forEach((node) => { node.setAttribute('aria-busy', 'true'); node.classList.add('saved-open-busy'); });
  const finish = () => { if (request === savedOpenRequest) busy.forEach((node) => { node.removeAttribute('aria-busy'); node.classList.remove('saved-open-busy'); }); };
  const origin = visibleView();
  if (origin === 'app' && (position.experience !== play || (position.book && position.book !== state.collectionId) || (position.product && position.product !== state.activeProductId))) await applyPendingMediaProjection();
  let committed = false; let committedRequest = null; let coreDataset = null; let committedProductId = null;
  const hydrationCurrent = () => committed && experienceLoadRequest === committedRequest
    && state.activeProfile?.pid === profileId && state.activeProfile?.createdAt === profileCreatedAt
    && state.activeProductId === committedProductId && state.dataset === coreDataset;
  try {
    const source = collectionSource.mediaSource;
    if (source && !stageAInspections.has(source)) scheduleStageAInspection();
    if (source && stageAInspections.has(source)) {
      const result = await stageAInspections.get(source).promise;
      if (!current() || source !== collectionSource.mediaSource) return false;
      if (!result?.snapshot && result?.status !== 'legacy') { play = null; showOnly('diksoochi'); showMediaConnectionPrompt(source); return false; }
    }
    if (!current() || (source && source !== collectionSource.mediaSource)) return false;
    const availableProducts = mediaProjection?.products || products;
    const product = position.product ? availableProducts.find((item) => item.id === position.product && item.config) : availableProducts.find((item) => item.config?.experiences?.some((entry) => entry.id === position.experience && (entry.bookId === position.book || entry.bookIds?.includes(position.book))));
    const experience = product?.config?.experiences?.find((item) => item.id === position.experience && item.available !== false);
    if (!experience) { if (current()) pwa.showStatus(i18n.t('diksoochi.experienceUnavailable')); return false; }
    const books = experience.bookIds?.length ? experience.bookIds : [experience.bookId].filter(Boolean);
    let book = position.book;
    if (!book) {
      if (!askBook) return false;
      book = await chooseSavedBook(books);
      if (!current() || !book) return false;
    }
    if (!books.includes(book) || (product.books && !product.books.find((entry) => entry.id === book)?.experiences.some((entry) => entry.id === position.experience && entry.supported))) { if (current()) pwa.showStatus(i18n.t('diksoochi.bookUnavailable')); return false; }
    if (collectionSource.requiresSelection) {
      state.pendingLocalDestination = { savedPosition: { ...position, product: product.id, book } };
      if (!startup) requestLocalCollections();
      return false;
    }
    if (startup) showOnly('loading');
    const staged = isolatedDestinationSource(product, book);
    const commitCore = async (dataset) => {
      if (!current()) { dataset.release?.(); return; }
      if (!dataset.rows.some((row) => row.sid === position.sid)) { dataset.release?.(); throw new Error('SAVED_VERSE_UNAVAILABLE'); }
      if (mediaProjection?.products) products = mediaProjection.products;
      if (product.id !== state.activeProductId) activateProduct(product.id, { updateUrl: false, preserveSavedOpen: true });
      else if (product.config !== distribution()) activateDistribution(product.config);
      if (!current()) { dataset.release?.(); return; }
      play = position.experience; requestedSid = position.sid; requestedCollection = book;
      requestedLanguage = position.language || state.activeProfile.contentLanguage; state.locationSource = 'resume';
      committedRequest = ++experienceLoadRequest;
      committedProductId = product.id;
      coreDataset = dataset;
      const started = await startPlayer(dataset, experienceForBook(play, book), { sid: position.sid, isCurrent: current });
      if (!started || !current()) return;
      committed = true;
    };
    const dataset = await staged.loadExperience(position.experience, { collectionId: book, onCoreReady: commitCore });
    if (!committed) {
      if (!current()) { dataset.release?.(); return false; }
      await commitCore(dataset);
    }
    if (!hydrationCurrent()) { dataset.release?.(); return false; }
    collectionSource.cache.set(`${position.experience}:${book}`, dataset);
    if (coreDataset !== dataset) await hydratePlayer(dataset, committedRequest, { isCurrent: hydrationCurrent });
    return true;
  } catch (error) {
    if (committed) {
      if (!hydrationCurrent()) return false;
      coreDataset.hydrating = false; document.documentElement.dataset.contentHydrating = 'false';
      return true;
    }
    if (!current()) return false;
    if (error?.code === 'KIT_UPDATE_REQUIRED') { pwa.requireUpdate(error.minimumKitVersion); showOnly('required-update'); return false; }
    if (startup) showOnly(origin === 'loading' ? 'diksoochi' : origin);
    pwa.showStatus(i18n.t(error?.message === 'SAVED_VERSE_UNAVAILABLE' ? 'diksoochi.verseUnavailable' : (navigator.onLine ? 'diksoochi.contentUnavailable' : 'diksoochi.offlineUnavailable')));
    return false;
  } finally { finish(); }
}

async function openJourneyRow(key, busyTarget = null) {
  const row = state.journeyRows?.get(key); if (!row) return;
  const experience = row.experienceId || row.experience;
  const location = row.legacy ? legacyExperienceLocation(experience) : { product: row.productId, book: row.bookId };
  if (!location) { pwa.showStatus(i18n.t('diksoochi.experienceUnavailable')); return; }
  await openSavedPosition({ ...location, experience, sid: row.sid }, { busyTarget });
}

async function openProfileLocation(profile, { honorExplicit = false } = {}) {
  if (honorExplicit && explicitLocationRequested) {
    state.locationSource = 'deep_link';
    return startRequestedExperience();
  }
  showOnly('loading');
  const intent = savedOpenRequest;
  const resume = await profileStore.getResume(profile.pid);
  mediaResumeRecord = resume;
  mediaSavedSelections = resume?.s25b?.selected || {};
  if (intent !== savedOpenRequest || state.activeProfile?.pid !== profile.pid) return;
  const position = chooseContinue(resume);
  requestedLanguage = position?.language || profile.contentLanguage;
  if (chooseLastView(resume) === 'experience' && position?.book) {
    const pendingOpen = openSavedPosition(position, { askBook: false, startup: true });
    const openIntent = savedOpenRequest;
    const opened = await pendingOpen;
    if (opened || openIntent !== savedOpenRequest || state.activeProfile?.pid !== profile.pid) return;
    if (state.pendingLocalDestination) { play = null; await startRequestedExperience(); requestLocalCollections(); return; }
  }
  const selectedProduct = await profileStore.getSelectedProduct(profile.pid);
  if (selectedProduct && selectedProduct !== state.activeProductId && products.some((product) => product.id === selectedProduct)) {
    activateProduct(selectedProduct, { updateUrl: false });
  }
  goToExperienceSelection(profile, { source: resume ? 'resume' : 'profile_selected', track: !resume });
}

async function openProfileForm(profile = null, { focusPreferences = false } = {}) {
  invalidateSavedOpen();
  state.profileReturnView = visibleView();
  if (state.profileReturnView === 'app') await applyPendingMediaProjection();
  closeOverlays({ restoreFocus: false });
  await profileUI.showForm(profile, { focusPreferences });
  document.getElementById('profile-dob').max = new Date().toISOString().slice(0, 10);
  showOnly('profile-setup');
}

async function openProfileSelection({ switching = true } = {}) {
  invalidateSavedOpen();
  state.profileReturnView = visibleView();
  state.profileSelectionMode = switching ? 'switch' : 'initial';
  if (state.profileReturnView === 'app') await applyPendingMediaProjection();
  closeOverlays({ restoreFocus: false });
  await profileUI.showSelection({ switching });
  showOnly('profile-selection');
}

async function initializeProfiles() {
  try {
    await profileStore.open();
    emitEvent('app_opened', { profile: null });
    const profiles = await profileStore.list();
    const requestedPid = normalizeProfileId(params.get('pid'));
    if (requestedPid) {
      const local = await profileStore.get(requestedPid);
      if (local) {
        await activateProfile(local);
        emitEvent('profile_selected');
        return openProfileLocation(local, { honorExplicit: true });
      }
      profileUI.showSetupProgress({ pid: requestedPid });
      showOnly('profile-setup');
      try {
        const attached = await profileRepository.attachSessionProfile({ expectedPid: requestedPid });
        if (attached.ok) return createProfile(attached.profile, { attached: true });
      } catch (_) {}
      await profileUI.showAttachForm({ pid: requestedPid, requireVerification: true });
      return showOnly('profile-setup');
    }
    if (!profiles.length) {
      if (location.hostname === '127.0.0.1' || location.hostname === 'localhost' || location.protocol === 'file:') return openProfileForm();
      try {
        const attached = await profileRepository.attachSessionProfile();
        if (attached.ok) return createProfile(attached.profile, { attached: true });
      } catch (_) {}
      await profileUI.showAttachForm();
      return showOnly('profile-setup');
    }
    let profile = null;
    if (!profile) {
      const defaultPid = await profileStore.defaultPid();
      profile = defaultPid ? await profileStore.get(defaultPid) : null;
    }
    if (!profile) return openProfileSelection({ switching: false });
    await activateProfile(profile);
    emitEvent('profile_selected');
    await openProfileLocation(profile, { honorExplicit: true });
  } catch (error) {
    try { emitEvent('profile_storage_failed', { details: { operation: 'initialize' } }); } catch (_) {}
    showError(i18n.t('profile.storageUnavailable') + ' ' + (error.message || ''));
  }
}

async function checkPlayerVersion() {
  if (location.protocol === 'file:') return true;
  try {
    const response = await fetch('data/app-version.json?check=' + Date.now(), { cache: 'no-store' });
    if (!response.ok) return true;
    const latest = await response.json();
    state.appMetadata = latest;
    document.getElementById('about-version').textContent = latest.version || appVersion;
    if (latest.version && appVersion !== latest.version && !navigator.serviceWorker?.controller) {
      const refreshed = new URL(location.href);
      refreshed.searchParams.set('v', latest.version);
      location.replace(refreshed.href);
      return false;
    }
  } catch (_) {
    return true;
  }
  return true;
}

function closeHomeExperienceDetail({ focus = false } = {}) {
  const panel = document.getElementById('experience-detail');
  const active = document.querySelector('[data-experience-card].active');
  panel.hidden = true;
  delete panel.dataset.experience;
  document.querySelectorAll('[data-experience-card]').forEach((card) => card.classList.remove('active'));
  if (focus) active?.focus();
}

function showHomeExperienceDetail(link) {
  invalidateSavedOpen();
  const experienceId = link.dataset.experienceCard;
  const definition = getExperience(experienceId);
  const item = selectedMediaBook()?.experiences.find((entry) => entry.id === experienceId);
  const detail = item ? { ...definition, ...item, kickerKey: '', noteKey: '', descriptionKey: '', featuresKey: '' } : definition;
  const panel = document.getElementById('experience-detail');
  document.querySelectorAll('[data-experience-card]').forEach((card) => card.classList.toggle('active', card === link));
  panel.dataset.experience = experienceId;
  document.getElementById('experience-detail-kicker').textContent = experienceText(detail, 'kicker');
  document.getElementById('experience-detail-title').textContent = detail.label;
  document.getElementById('experience-detail-description').textContent = experienceText(detail, 'description');
  document.getElementById('experience-detail-features').replaceChildren(...experienceText(detail, 'features').split('|').filter(Boolean).map((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
  const action = document.getElementById('experience-detail-action');
  action.href = link.href;
  action.dataset.unsupported = String(detail.supported === false);
  action.querySelector('span').textContent = detail.supported === false ? i18n.t('navigation.updateRequired') : i18n.t('diksoochi.continue');
  document.querySelector('#experience-detail .experience-detail-art').style.backgroundImage = cssUrl(detail.cardImage);
  panel.hidden = false;
  // The detail is below the experience cards. Move it into view immediately so
  // the first click never looks unresponsive, especially in file mode.
  panel.scrollIntoView({ behavior: 'auto', block: 'center' });
}

async function startRequestedExperience() {
  if (collectionSource.hasPendingMediaUpdate && state.dataset && play && play !== state.dataset.experience?.id) await applyPendingMediaProjection();
  const source = collectionSource.mediaSource;
  if (source && !stageAInspections.has(source)) scheduleStageAInspection();
  const inspection = source && stageAInspections.get(source);
  if (!play && inspection?.complete && !inspection.result?.snapshot && inspection.result?.status !== 'legacy') { showOnly('diksoochi'); showMediaConnectionPrompt(source); return; }
  if (!play && inspection && !inspection.complete) {
    document.getElementById('product-list').replaceChildren(); document.getElementById('book-list').replaceChildren(); document.getElementById('experience-list').replaceChildren();
    document.getElementById('continue-journey-link').hidden = true; return showOnly('diksoochi');
  }
  if (play && inspection) {
    const result = await inspection.promise;
    if (source !== collectionSource.mediaSource) return;
    if (!result?.snapshot && result?.status !== 'legacy') { play = null; requestedSid = null; showOnly('diksoochi'); showMediaConnectionPrompt(source); return; }
  }
  if (source && source !== collectionSource.mediaSource) return;
  if (mediaProjection && !mediaProjection.products.length) {
    if (play) return showError(i18n.t('diksoochi.experienceUnavailable'));
    document.getElementById('product-list').replaceChildren(); document.getElementById('book-list').replaceChildren(); document.getElementById('experience-list').replaceChildren();
    document.getElementById('continue-journey-link').hidden = true; return showOnly('diksoochi');
  }
  if (play && mediaProjection?.products) {
    const requested = params.has('product') ? requestedProduct : null;
    const eligible = products.filter((product) => product.books?.some((book) => (!requestedCollection || book.id === requestedCollection) && book.experiences.some((entry) => entry.id === play)));
    const target = requested ? products.find((product) => product.id === requested) : (eligible.find((product) => product.id === state.activeProductId) || eligible[0]);
    if (!target || !eligible.some((product) => product.id === target.id)) return showError(i18n.t('diksoochi.experienceUnavailable'));
    if (target.id !== state.activeProductId) {
      const saved = { play, requestedSid, requestedCollection, requestedLanguage, requestedProduct };
      activateProduct(target.id, { updateUrl: false });
      ({ play, requestedSid, requestedCollection, requestedLanguage, requestedProduct } = saved);
    }
  }
  renderProductPills();
  const selected = selectedMediaBook();
  const visibleIds = selected ? new Set(selected.experiences.map((item) => item.id)) : null;
  const experienceIds = availableExperiences().map(([id]) => id).filter((id) => !visibleIds || visibleIds.has(id));
  if (!experienceIds.length && collectionSource.requiresSelection) {
    state.pendingLocalDestination = { play, requestedSid, requestedLanguage, requestedCollection, product: state.activeProductId };
    play = null;
    requestedSid = null;
    return requestLocalCollections();
  }
  const resumes = new Map(await Promise.all(experienceIds.map(async (experienceId) => [
    experienceId,
    await profileStore.getExperienceResume(state.activeProfile.pid, experienceId, state.activeProductId, getExperience(experienceId)?.bookId || '')
  ])));
  const chooserUrls = new Map(experienceIds.map((experienceId) => {
    const resume = resumes.get(experienceId);
    const chooserUrl = new URL(location.href);
    chooserUrl.searchParams.set('play', experienceId);
    chooserUrl.searchParams.set('product', state.activeProductId);
    chooserUrl.searchParams.delete('view');
    if (resume?.sid) chooserUrl.searchParams.set('sid', resume.sid);
    else chooserUrl.searchParams.delete('sid');
    if (selected?.id || resume?.book) { chooserUrl.searchParams.set('book', selected?.id || resume.book); chooserUrl.searchParams.set('collection', selected?.id || resume.book); }
    else { chooserUrl.searchParams.delete('book'); chooserUrl.searchParams.delete('collection'); }
    chooserUrl.searchParams.delete('pid');
    const language = resume?.language || (distribution().languages.content.includes(requestedLanguage) ? requestedLanguage : state.activeProfile.contentLanguage);
    if (language && language !== distribution().languages.defaultContent) chooserUrl.searchParams.set('lang', language);
    else chooserUrl.searchParams.delete('lang');
    const card = document.getElementById(experienceId + '-link');
    if (card) card.href = chooserUrl.href;
    return [experienceId, chooserUrl];
  }));
  const latest = await profileStore.getResume(state.activeProfile.pid);
  mediaResumeRecord = latest;
  mediaSavedSelections = latest?.s25b?.selected || {};
  const rememberedBook = latest?.s25b?.selected?.[state.activeProductId]?.book;
  if (rememberedBook && !mediaBookSelection.has(mediaBookSelectionKey(state.activeProductId)) && activeProduct()?.books?.some((book) => book.id === rememberedBook)) {
    mediaBookSelection.set(mediaBookSelectionKey(state.activeProductId), rememberedBook); renderBookPills(); renderExperienceCards();
    return startRequestedExperience();
  }
  const latestPoint = chooseContinue(latest);
  const continueProductId = latestPoint?.product && products.some((product) => product.id === latestPoint.product)
    ? latestPoint.product : state.activeProductId;
  const continueProduct = products.find((product) => product.id === continueProductId) || activeProduct();
  const continueExperience = (continueProduct.config.experiences || []).some((experience) => experience.id === latestPoint?.experience && experience.available !== false)
    ? latestPoint.experience : continueProduct.config.defaultExperience;
  const continueDefinition = (continueProduct.config.experiences || []).find((experience) => experience.id === continueExperience) || { label: continueExperience };
  const continueResume = latestPoint?.experience === continueExperience ? latestPoint : null;
  const chooserUrl = new URL(location.href);
  chooserUrl.searchParams.set('product', continueProductId);
  chooserUrl.searchParams.set('play', continueExperience);
  chooserUrl.searchParams.delete('view');
  if (continueResume?.sid) chooserUrl.searchParams.set('sid', continueResume.sid);
  else chooserUrl.searchParams.delete('sid');
  if (continueResume?.book) { chooserUrl.searchParams.set('book', continueResume.book); chooserUrl.searchParams.set('collection', continueResume.book); }
  else { chooserUrl.searchParams.delete('book'); chooserUrl.searchParams.delete('collection'); }
  chooserUrl.searchParams.delete('pid');
  const continueLink = document.getElementById('continue-journey-link');
  continueLink.href = chooserUrl.href;
  continueLink.dataset.experience = continueExperience;
  continueLink.dataset.savedPosition = continueResume ? 'true' : 'false';
  continueLink.style.setProperty('--experience-card-image', cssUrl(continueDefinition.cardImage));
  continueLink.setAttribute('aria-label', continueResume?.sid
    ? i18n.t('diksoochi.resumeExperience', { experience: continueDefinition.label, sid: continueResume.sid })
    : i18n.t('diksoochi.beginExperience', { experience: continueDefinition.label }));
  document.getElementById('continue-journey-kicker').textContent = continueResume?.sid
    ? i18n.t('diksoochi.resumeLabel', { experience: continueDefinition.label })
    : i18n.t('diksoochi.beginLabel');
  document.getElementById('continue-journey-title').textContent = continueResume?.sid
    ? i18n.t('diksoochi.shlokaLabel', { sid: continueResume.sid })
    : continueDefinition.label;
  if (!play) {
    const summary = await profileStore.getStageBSummary(state.activeProfile.pid, state.activeProductId);
    document.getElementById('diksoochi-greeting').textContent = i18n.t('diksoochi.greeting', { name: state.activeProfile.name });
    const knowSummary = document.getElementById('diksoochi-know-summary');
    const knowSummaryText = document.getElementById('diksoochi-know-summary-text');
    const journeyStatements = document.getElementById('diksoochi-journey-statements');
    const journeyEmpty = document.getElementById('diksoochi-journey-empty');
    const hasJourneyDetails = summary.hasRows;
    knowSummaryText.textContent = summary.shlokas > 0
      ? i18n.t('diksoochi.knowSummary', {
          chapterText: i18n.t(summary.chapters === 1 ? 'diksoochi.chapterOne' : 'diksoochi.chapterMany', { count: summary.chapters }),
          shlokaText: i18n.t(summary.shlokas === 1 ? 'diksoochi.shlokaOne' : 'diksoochi.shlokaMany', { count: summary.shlokas })
        })
      : '';
    knowSummary.hidden = !hasJourneyDetails;
    journeyStatements.hidden = !hasJourneyDetails;
    journeyEmpty.hidden = hasJourneyDetails;
    const detail = document.getElementById('experience-detail');
    if (!detail.hidden && !document.querySelector(`[data-experience-card="${CSS.escape(detail.dataset.experience || '')}"]`)) closeHomeExperienceDetail();
    syncHomeCollectionSource();
    return showOnly('diksoochi');
  }

  if (collectionSource.requiresSelection) {
    state.pendingLocalDestination = { play, requestedSid, requestedLanguage, requestedCollection, product: state.activeProductId };
    play = null;
    requestedSid = null;
    return requestLocalCollections();
  }

  let experience = experienceForBook(play, requestedCollection || selectedMediaBook()?.id);
  if (experience && activeProduct()?.books?.length) {
    const matchingBooks = activeProduct().books.filter((book) => book.experiences.some((item) => item.id === play && item.supported));
    if (!requestedCollection && state.locationSource === 'deep_link' && (matchingBooks.length > 1 || legacyExperienceLocation(play)?.book === null)) {
      requestedCollection = await chooseSavedBook(matchingBooks.map((book) => book.id));
      if (!requestedCollection) return goToExperienceSelection(state.activeProfile, { source: 'cancelled_link', track: false });
    }
    if (requestedCollection && !matchingBooks.some((book) => book.id === requestedCollection)) return showError(i18n.t('diksoochi.experienceUnavailable'));
    experience = experienceForBook(play, requestedCollection || matchingBooks[0]?.id);
  }
  if (!experience || !experience.available || !experience.supported) {
    if (state.locationSource === 'resume') {
      state.locationSource = null;
      return goToExperienceSelection(state.activeProfile, { source: 'invalid_resume' });
    }
    return showError(`The requested experience is not available in ${distribution().name}.`);
  }

  showOnly('loading');
  const request = ++experienceLoadRequest;
  let coreStarted = false;
  try {
    const loadingExperience = play;
    const dataset = await collectionSource.loadExperience(play, {
      collectionId: requestedCollection || '',
      onCoreReady: async (coreDataset) => {
        if (request !== experienceLoadRequest || play !== loadingExperience) return;
        coreStarted = true;
        await startPlayer(coreDataset, experience);
      }
    });
    if (request !== experienceLoadRequest || play !== loadingExperience) return;
    if (coreStarted) await hydratePlayer(dataset, request);
    else await startPlayer(dataset, experience);
  } catch (error) {
    if (error?.code === 'KIT_UPDATE_REQUIRED') { pwa.requireUpdate(error.minimumKitVersion); showOnly('required-update'); return; }
    emitEvent('data_load_failed', {
      context: { experience: play, language: requestedLanguage || state.activeProfile.contentLanguage },
      details: { source: 'automatic' }
    });
    if (!coreStarted) showDataChooser(error.message);
  }
}

async function hydratePlayer(dataset, request, { isCurrent = () => true } = {}) {
  const preferred = dataset.navigation?.model && play
    ? await profileStore.getNavigationView(state.activeProfile.pid, state.activeProductId, dataset.contentSource?.bookId || dataset.collectionId || '', play).catch(() => null)
    : null;
  if (request !== experienceLoadRequest || !isCurrent()) return;
  const sid = currentRow()?.sid;
  state.dataset = dataset;
  state.collectionId = dataset.collectionId || null;
  document.documentElement.dataset.contentSource = dataset.contentSource?.type || 'unknown';
  document.documentElement.dataset.contentBook = dataset.contentSource?.bookId || '';
  document.documentElement.dataset.contentVersion = dataset.contentSource?.contentVersion || '';
  document.documentElement.dataset.contentHydrating = 'false';
  const index = sid ? findSid(sid) : -1;
  state.index = index >= 0 ? index : 0;
  state.navigationModel = dataset.navigation?.model || null;
  if (state.navigationModel) {
    const selection = selectNavigationState(state.navigationModel, { viewId: preferred, sid: currentRow()?.sid || '', mode: 'link' });
    if (selection) state.navigationViewId = selection.viewId;
    else { state.navigationModel = null; state.navigationViewId = null; console.warn('No enabled navigation view contains the displayed verse; using chapter order.'); }
  } else if (dataset.navigation?.error) console.warn('Navigation views unavailable; using chapter order:', dataset.navigation.error);
  if (play) {
    buildChapterList();
    buildCollectionList();
    render({ trackLocation: false, trackEngagement: false });
  }
}

function recordMediaCheck() {
  try { localStorage.setItem(MEDIA_CHECK_KEY, String(Date.now())); } catch (_) {}
}

async function applyPendingMediaProjection() {
  const source = collectionSource.mediaSource;
  if (!source || !collectionSource.applyPendingMediaUpdate()) return false;
  stageAInspections.delete(source);
  if (source.productConfiguration) {
    await applyMediaProjection(source.productConfiguration, { force: true });
    const result = { status: 'fresh', readerAuthority: 'app', snapshot: source.productConfiguration };
    stageAInspections.set(source, { books: new Set(), complete: true, result, promise: Promise.resolve(result) });
  } else { mediaProjection = null; scheduleStageAInspection(); }
  return true;
}

async function checkForMediaUpdates({ force = false } = {}) {
  if (!navigator.onLine || collectionSource.usesLocalFiles || !collectionSource.mediaSource) return;
  if (mediaCheckPromise) return mediaCheckPromise;
  const source = collectionSource.mediaSource;
  const book = state.dataset?.contentSource?.bookId;
  mediaCheckPromise = collectionSource.checkForMediaUpdates(book ? [book] : [])
    .then(async (result) => {
      recordMediaCheck();
      if (result?.changed && source === collectionSource.mediaSource) {
        const snapshot = source.pendingUpdate?.productConfiguration;
        if (snapshot) {
          try { localStorage.setItem(`${platformId}-stage-a-config:${source.label}`, JSON.stringify({ catalog: snapshot.catalog, files: [...snapshot.files] })); } catch (_) {}
        }
        if (!play) await applyPendingMediaProjection();
      }
    }).catch((error) => { if (error?.code === 'KIT_UPDATE_REQUIRED') { pwa.requireUpdate(error.minimumKitVersion); showOnly('required-update'); } else console.warn('Media refresh failed:', error); }).finally(() => { mediaCheckPromise = null; });
  return mediaCheckPromise;
}

async function startPlayer(dataset, experience, { sid = requestedSid, isCurrent = () => true } = {}) {
  if (!isCurrent()) return false;
  const presentation = dataset.experience?.presentation || {};
  experience = { ...experience, ...presentation, panels: presentation.panels ? normalizePanels(presentation.panels) : experience.panels };
  if (state.renderer) state.renderer.destroy();
  state.dataset = dataset;
  document.documentElement.dataset.contentHydrating = String(Boolean(dataset.hydrating));
  document.documentElement.dataset.contentSource = dataset.contentSource?.type || 'unknown';
  document.documentElement.dataset.contentBook = dataset.contentSource?.bookId || '';
  document.documentElement.dataset.contentVersion = dataset.contentSource?.contentVersion || '';
  state.collectionId = dataset.collectionId || null;
  state.navigationModel = dataset.navigation?.model || null;
  state.navigationViewId = null;
  recordMediaCheck();
  const model = distribution().languages;
  state.language = model.content.includes(requestedLanguage) ? requestedLanguage : (model.content.includes(state.activeProfile.contentLanguage) ? state.activeProfile.contentLanguage : model.defaultContent);
  const panelLanguageOverrides = await profileStore.getPanelLanguages(state.activeProfile.pid, state.activeProductId, play).catch(() => ({}));
  if (!isCurrent()) return false;
  state.panelLanguageOverrides = panelLanguageOverrides;
  state.panelLanguages = resolvePanelLanguages({ panels: experience.panels, languageModel: model, preferred: state.language, overrides: state.panelLanguageOverrides, availableLanguages: Object.keys(dataset.rows?.[0]?.languages || {}).concat(model.source) });
  const requestedIndex = sid ? findSid(sid) : -1;
  if (state.locationSource === 'resume' && sid && requestedIndex < 0) {
    state.locationSource = null;
    return goToExperienceSelection(state.activeProfile, { source: 'invalid_resume' });
  }
  if (state.navigationModel) {
    const preferred = await profileStore.getNavigationView(state.activeProfile.pid, state.activeProductId, dataset.contentSource?.bookId || state.collectionId || '', play).catch(() => null);
    if (!isCurrent()) return false;
    const selection = selectNavigationState(state.navigationModel, { viewId: preferred, sid: sid || '', mode: sid ? 'link' : 'switch' });
    if (!selection) return showError('The requested verse is not available in any navigation view.');
    state.navigationViewId = selection.viewId;
    sid = selection.sid;
  } else if (dataset.navigation?.error) console.warn('Navigation views unavailable; using chapter order:', dataset.navigation.error);
  const gitaSaraView = experience.renderer === 'player-3'
    ? (await profileStore.getGitaSaraView(state.activeProfile.pid).catch(() => null)) || 'two_panel'
    : null;
  if (!isCurrent()) return false;
  const renderer = await experience.load({
    experience,
    translate,
    gitaSaraView,
    onGitaSaraViewChange: (view) => profileStore.setGitaSaraView(state.activeProfile.pid, view)
      .catch(() => {})
      .finally(() => emitEvent('gita_sara_view_changed', {
        context: verseContext(),
        details: { view }
      }))
  });
  if (!isCurrent()) { renderer?.destroy?.(); return false; }
  state.renderer = renderer;
  state.renderer.mount(document.getElementById('renderer-root'));
  syncQuestionsMenu();

  const defaultIndex = findSid('1.B');
  const selectedIndex = sid ? findSid(sid) : -1;
  state.index = selectedIndex >= 0 ? selectedIndex : (defaultIndex >= 0 ? defaultIndex : 0);
  emitEvent('experience_selected', { context: { experience: play, language: state.language } });

  bindEvents();
  buildChapterList();
  buildCollectionList();
  showOnly('app');
  render({ source: state.locationSource || (sid ? 'deep_link' : 'experience_selection') });
  return true;
}

function showDataChooser(message) {
  showOnly('data-chooser');
  document.getElementById('file-error').textContent = message || '';
  document.getElementById('collections-folder-input').value = '';
}

function showError(message) {
  showOnly('error');
  document.getElementById('error-message').textContent = message;
}

function currentRow() {
  return state.dataset && state.dataset.rows[state.index];
}

function findSid(sid) {
  const target = String(sid || '').trim().toUpperCase();
  return state.dataset.rows.findIndex((row) => String(row.sid).toUpperCase() === target);
}

function chapterNameFor(cid, language) {
  const row = state.dataset.rows.find((candidate) => candidate.cid === cid && (
    language === 'sa' ? candidate.source.chapterName : candidate.languages[language]?.chapterName
  ));
  return row ? (language === 'sa' ? row.source.chapterName : row.languages[language]?.chapterName || '') : '';
}

function chapterIconFor(cid) {
  const chapterIcon = state.dataset.chapterIcons?.get(cid);
  if (chapterIcon) return chapterIcon;
  const row = state.dataset.rows.find((candidate) => candidate.cid === cid && candidate.media.chapterIconUrl);
  return row ? row.media.chapterIconUrl : '';
}

function audioSource(row) {
  const source = row.media.primaryAudioUrl || row.media.chantFullSaUrl;
  return source || '';
}

function syncQuestionsMenu() {
  const button = document.getElementById('questions-button');
  const supported = Boolean(state.renderer?.supportsQuestions);
  button.hidden = !supported;
  if (!supported) return;
  const visible = state.renderer.questionsVisible?.() !== false;
  button.setAttribute('aria-pressed', String(visible));
  button.querySelector('.top-menu-label').textContent = i18n.t(visible ? 'menu.questionsOn' : 'menu.questionsOff');
}

async function toggleQuestions() {
  if (!state.renderer?.supportsQuestions) return false;
  const changed = await state.renderer.toggleQuestions?.();
  if (changed) {
    syncQuestionsMenu();
    setMenuOpen(false);
  }
  return Boolean(changed);
}

function render(options = {}) {
  const row = currentRow();
  if (!row) return;
  audioPlayer.setSource(audioSource(row));
  const chapterName = chapterNameFor(row.cid, state.language);
  const activeView = state.navigationModel?.views.find((view) => view.view_id === state.navigationViewId);
  const groupId = activeView?.type === 'grouped' ? state.navigationModel.sequences[activeView.sequence]?.find((entry) => entry.sid === row.sid)?.group_id : '';
  const group = groupId && state.navigationModel.groups.find((entry) => entry.view_id === state.navigationViewId && entry.group_id === groupId);
  const groupName = group && (group.chapter ? chapterNameFor(group.chapter, state.language) : ((state.navigationModel.groupNames[state.language] || []).find((entry) => entry.view_id === state.navigationViewId && entry.group_id === groupId)?.name || (state.navigationModel.groupNames.en || []).find((entry) => entry.view_id === state.navigationViewId && entry.group_id === groupId)?.name));
  document.getElementById('chapter-title').textContent = group ? (groupName || groupId) : row.cid + (chapterName ? ' — ' + chapterName : '');
  const chapterIcon = document.getElementById('chapter-icon');
  const iconPath = group && !group.chapter ? '' : chapterIconFor(group?.chapter || row.cid);
  chapterIcon.hidden = !iconPath;
  if (iconPath) chapterIcon.src = iconPath;
  else chapterIcon.removeAttribute('src');
  document.getElementById('sid-label').textContent = row.sid;
  const navigationRows = state.navigationModel && readNavigationModel(state.navigationModel, state.navigationViewId)?.sids;
  const position = navigationRows ? navigationRows.indexOf(row.sid) + 1 : state.index + 1;
  document.getElementById('position-label').textContent = position + ' / ' + (navigationRows?.length || state.dataset.rows.length);
  document.querySelector('#language-button .top-menu-label').textContent = i18n.t('menu.contentLanguage', { language: languageLabel(distribution().languages, state.language) });
  const experience = getExperience(play);
  state.panelLanguages = resolvePanelLanguages({ panels: experience?.panels || [], languageModel: distribution().languages, preferred: state.language, overrides: state.panelLanguageOverrides, availableLanguages: Object.keys(row.languages || {}).concat(distribution().languages.source) });
  state.renderer.render(row, state.language, state.panelLanguages);
  syncQuestionsMenu();
  if (!options.swipePanel) document.getElementById('renderer-root').scrollTop = 0;
  state.experienceResumes.set(`${state.activeProductId}:${play}`, {
    product: state.activeProductId,
    experience: play,
    sid: row.sid,
    language: state.language,
    savedAt: new Date().toISOString()
  });
  updateUrl();
  updateChapterSelection();
  updateCollectionUi();
  if (options.trackEngagement !== false) trackVerseEngagement(row);
  if (options.trackLocation !== false) {
    const source = options.source || state.locationSource || 'render';
    state.locationSource = null;
    emitEvent('location_changed', {
      context: {
        product: state.activeProductId,
        experience: play,
        sid: row.sid,
        chapter: row.cid,
        language: state.language
      },
      details: { source }
    });
  }
}

function trackVerseEngagement(row) {
  if (engagementTimer) clearInterval(engagementTimer);
  const thresholds = new Map([
    [2000, 'verse_viewed'],
    [10000, 'verse_engaged_10s'],
    [30000, 'verse_engaged_30s'],
    [60000, 'verse_engaged_60s']
  ]);
  let activeMilliseconds = 0;
  let lastTick = Date.now();
  engagementTimer = setInterval(() => {
    const now = Date.now();
    const elapsed = now - lastTick;
    lastTick = now;
    if (document.visibilityState !== 'visible' || currentRow()?.sid !== row.sid) return;
    activeMilliseconds += Math.min(elapsed, 1500);
    thresholds.forEach((event, threshold) => {
      if (activeMilliseconds >= threshold) {
        emitEvent(event, { context: verseContext(row) });
        thresholds.delete(threshold);
      }
    });
    if (!thresholds.size) {
      clearInterval(engagementTimer);
      engagementTimer = null;
    }
  }, 1000);
}

function updateUrl() {
  const next = new URL(location.href);
  next.searchParams.set('product', state.activeProductId);
  next.searchParams.set('play', play);
  next.searchParams.set('sid', currentRow().sid);
  if (state.collectionId) { next.searchParams.set('book', state.collectionId); next.searchParams.set('collection', state.collectionId); }
  else { next.searchParams.delete('book'); next.searchParams.delete('collection'); }
  if (state.language !== distribution().languages.defaultContent) next.searchParams.set('lang', state.language);
  else next.searchParams.delete('lang');
  history.replaceState(null, '', next);
}

function navigate(offset, source = offset > 0 ? 'next' : 'previous', swipeTarget = null) {
  const nextSid = state.navigationModel ? stepNavigationSid(state.navigationModel, state.navigationViewId, currentRow()?.sid, offset) : null;
  if (state.navigationModel && !nextSid) return;
  const next = state.navigationModel ? findSid(nextSid) : state.index + offset;
  if (next < 0 || next >= state.dataset.rows.length) return;
  const swipePanel = swipeTarget && document.documentElement.classList.contains('mobile-layout')
    ? state.renderer.swipePanel?.(swipeTarget) : null;
  state.index = next;
  render({ source, swipePanel });
  if (swipePanel) {
    state.renderer.restoreSwipePanel(swipePanel);
    return;
  }
  if (matchMedia('(max-width: 760px)').matches) window.scrollTo({ top: 0, behavior: 'smooth' });
}

function swipeIsBlocked(target) {
  return !document.getElementById('top-menu').hidden
    || Boolean(document.querySelector('.overlay:not([hidden])'))
    || Boolean(target.closest('button, input, select, textarea, a, .controlbar'));
}

function beginSwipe(event) {
  swipe.active = event.touches.length === 1 && !swipeIsBlocked(event.target);
  if (!swipe.active) return;
  swipe.x = event.touches[0].clientX;
  swipe.y = event.touches[0].clientY;
  swipe.startedAt = Date.now();
}

function finishSwipe(event) {
  if (!swipe.active || event.changedTouches.length !== 1) return;
  swipe.active = false;
  const deltaX = event.changedTouches[0].clientX - swipe.x;
  const deltaY = event.changedTouches[0].clientY - swipe.y;
  if (Date.now() - swipe.startedAt > 1200) return;
  if (Math.abs(deltaX) < 55 || Math.abs(deltaX) < Math.abs(deltaY) * 1.25) return;
  navigate(deltaX < 0 ? 1 : -1, 'swipe', event.target);
}

function setLanguage(language) {
  if (!distribution().languages.content.includes(language)) return;
  state.language = language;
  requestedLanguage = state.language;
  state.activeProfile.contentLanguage = state.language;
  profileStore.save(state.activeProfile).then((profile) => {
    state.activeProfile = profile;
    profileUI.renderPills(profile);
  }).catch(() => {});
  emitEvent('language_changed', {
    context: { product: state.activeProductId, experience: play, sid: currentRow().sid, chapter: currentRow().cid, language: state.language },
    details: { source: 'language_menu' }
  });
  buildCollectionList();
  if (state.navigationModel) buildChapterList();
  renderProductPills();
  render({ source: 'language_change' });
}

function openOverlay(id) {
  invalidateSavedOpen();
  state.overlayOpener = document.getElementById('top-menu').contains(document.activeElement)
    ? document.getElementById('menu-button')
    : document.activeElement;
  setMenuOpen(false);
  document.getElementById(id).hidden = false;
  if (id === 'goto-overlay') {
    document.getElementById('goto-input').value = currentRow().sid;
    document.getElementById('goto-error').textContent = '';
    requestAnimationFrame(() => document.getElementById('goto-input').select());
  } else if (id === 'collections-overlay') {
    requestAnimationFrame(() => (document.querySelector('.collection-button.active') || document.querySelector('.collection-button'))?.focus());
  } else if (id === 'chapters-overlay') {
    pendingContents = null; renderContentsSelectors();
    requestAnimationFrame(() => {
      const current = document.querySelector('.chapter-button.active');
      const grouped = !document.getElementById('navigation-groups').hidden;
      const target = grouped ? (document.querySelector('.navigation-group-button[aria-current="location"]') || document.querySelector('.navigation-group-button')) : (current || document.querySelector('.chapter-button'));
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest' });
    });
  } else if (id === 'language-overlay') {
    document.querySelectorAll('.language-option').forEach((button) => {
      button.classList.toggle('active', button.dataset.language === state.language);
      button.setAttribute('aria-pressed', button.dataset.language === state.language ? 'true' : 'false');
    });
    requestAnimationFrame(() => document.querySelector('.language-option.active')?.focus());
  }
}

function closeOverlays({ restoreFocus = true } = {}) {
  let closed = false;
  ['goto-overlay', 'collections-overlay', 'chapters-overlay', 'language-overlay', 'help-overlay', 'analytics-info-overlay', 'profile-menu-overlay', 'about-overlay'].forEach((id) => {
    const overlay = document.getElementById(id);
    if (!overlay.hidden) { overlay.hidden = true; closed = true; }
  });
  if (closed && restoreFocus && state.overlayOpener && document.contains(state.overlayOpener)) state.overlayOpener.focus();
  if (closed) state.overlayOpener = null;
  return closed;
}

function setMenuOpen(open) {
  const menu = document.getElementById('top-menu');
  const button = document.getElementById('menu-button');
  menu.hidden = !open;
  button.setAttribute('aria-expanded', open ? 'true' : 'false');
  button.setAttribute('aria-label', open ? i18n.t('menu.close') : i18n.t('menu.open'));
  if (open) requestAnimationFrame(() => menuOptions()[0]?.focus());
  else if (menu.contains(document.activeElement)) button.focus();
}

function toggleMenu() {
  setMenuOpen(document.getElementById('top-menu').hidden);
}

function menuOptions() {
  return Array.from(document.querySelectorAll('#top-menu .top-menu-item:not([hidden])'));
}

function moveMenuFocus(offset) {
  const options = menuOptions();
  if (!options.length) return;
  const current = options.indexOf(document.activeElement);
  options[(current + offset + options.length) % options.length].focus();
}

function selectChapterButton(button) {
  if (!button) return;
  state.index = Number(button.dataset.index);
  closeOverlays({ restoreFocus: false });
  render({ source: 'chapter' });
  document.getElementById('chapter-trigger').focus();
}

function moveChapterFocus(key) {
  const buttons = Array.from(document.querySelectorAll('.chapter-button'));
  const current = Math.max(0, buttons.indexOf(document.activeElement));
  const columns = Math.max(1, getComputedStyle(document.getElementById('chapter-list')).gridTemplateColumns.split(' ').length);
  let next = current;
  if (key === 'ArrowLeft') next = Math.max(0, current - 1);
  else if (key === 'ArrowRight') next = Math.min(buttons.length - 1, current + 1);
  else if (key === 'ArrowUp') next = Math.max(0, current - columns);
  else if (key === 'ArrowDown') next = Math.min(buttons.length - 1, current + columns);
  else if (key === 'Home') next = 0;
  else if (key === 'End') next = buttons.length - 1;
  buttons[next]?.focus();
}

function chooseLanguage(language) {
  closeOverlays();
  setLanguage(language);
}

async function goHome() {
  setMenuOpen(false);
  await applyPendingMediaProjection();
  if (mediaProjection?.products) {
    products = mediaProjection.products;
    if (!products.some((item) => item.id === state.activeProductId)) state.activeProductId = products[0]?.id;
    if (activeProduct()?.config) activateDistribution(activeProduct().config);
  }
  goToExperienceSelection();
}

function goToSid(sid) {
  const found = findSid(sid);
  if (found < 0) return false;
  if (state.navigationModel) {
    const selection = selectNavigationState(state.navigationModel, { viewId: state.navigationViewId, sid: state.dataset.rows[found].sid, mode: 'link' });
    if (!selection) return false;
    if (selection.viewId !== state.navigationViewId) setNavigationView(selection.viewId, selection.sid);
  }
  state.index = found;
  closeOverlays({ restoreFocus: false });
  render({ source: 'goto' });
  document.getElementById('chapter-trigger').focus();
  return true;
}

function setNavigationView(viewId, sid = currentRow()?.sid) {
  if (!state.navigationModel) return;
  const selection = selectNavigationState(state.navigationModel, { viewId, sid, mode: 'switch' });
  if (!selection) return;
  state.navigationViewId = selection.viewId;
  state.index = findSid(selection.sid);
  profileStore.setNavigationView(state.activeProfile.pid, state.activeProductId, state.dataset.contentSource?.bookId || state.collectionId || '', play, selection.viewId).catch(() => {});
  buildChapterList();
}

let pendingContents = null;
function renderContentsSelectors() {
  const wrapper = document.getElementById('contents-selectors');
  if (!products.some((item) => item.books?.length) || !state.dataset) { wrapper.hidden = true; return; }
  wrapper.hidden = false;
  const currentBook = state.dataset.contentSource?.bookId || state.collectionId;
  pendingContents ||= { product: state.activeProductId, book: currentBook, experience: play };
  let product = products.find((entry) => entry.id === pendingContents.product && entry.books?.length) || products.find((entry) => entry.books?.length);
  pendingContents.product = product.id;
  const savedSelection = mediaSavedSelections[product.id] || {};
  const defaultBook = mediaProjection?.graph.find((entry) => entry.id === product.id)?.defaultExperience?.bookId;
  let book = product.books.find((entry) => entry.id === pendingContents.book) || product.books.find((entry) => entry.id === savedSelection.book) || product.books.find((entry) => entry.id === defaultBook) || product.books[0];
  pendingContents.book = book.id;
  const defaultPair = mediaProjection?.graph.find((entry) => entry.id === product.id)?.defaultExperience;
  let experience = book.experiences.find((entry) => entry.id === pendingContents.experience) || book.experiences.find((entry) => entry.id === savedSelection.experiences?.[book.id]) || book.experiences.find((entry) => defaultPair?.bookId === book.id && entry.id === defaultPair.experienceId) || book.experiences.find((entry) => entry.supported) || book.experiences[0];
  pendingContents.experience = experience.id;
  const populate = (id, entries, selected) => {
    const select = document.getElementById(id);
    select.replaceChildren(...entries.map((item) => { const option = document.createElement('option'); option.value = item.id; option.textContent = item.name || item.label || item.id; return option; }));
    select.value = selected; select.hidden = entries.length < 2;
    const text = document.getElementById(`${id}-text`); text.hidden = entries.length !== 1; text.textContent = entries[0]?.name || entries[0]?.label || entries[0]?.id || '';
  };
  populate('contents-product', products.map((item) => ({ id: item.id, name: productLabel(item, i18n.language).name })), product.id);
  populate('contents-book', product.books, book.id);
  populate('contents-experience', book.experiences, experience.id);
  const same = pendingContents.product === state.activeProductId && pendingContents.book === currentBook && pendingContents.experience === play;
  const action = document.getElementById('contents-open');
  const savedSid = mediaResumeRecord?.s25b?.positions?.[product.id]?.[book.id]?.[experience.id]?.sid;
  action.hidden = same; action.textContent = experience.supported ? i18n.t(savedSid ? 'navigation.resumeExperience' : 'navigation.openExperience', { name: experience.label, sid: savedSid }) : i18n.t('navigation.updateRequired');
  const grouped = state.navigationModel?.views.find((view) => view.view_id === state.navigationViewId)?.type === 'grouped';
  document.getElementById('chapter-list').hidden = !same || Boolean(grouped);
  document.getElementById('navigation-groups').hidden = !same || !grouped;
  if (!same) document.getElementById('navigation-view-label').hidden = true;
  else document.getElementById('navigation-view-label').hidden = (state.navigationModel?.views.filter((view) => String(view.enabled) === 'true').length || 0) === 0;
}
async function openPendingContents() {
  if (!pendingContents) return;
  const position = { ...pendingContents }; const product = products.find((entry) => entry.id === position.product);
  const item = product?.books?.find((book) => book.id === position.book)?.experiences.find((entry) => entry.id === position.experience);
  if (!item?.supported) { await pwa.checkForUpdate({ force: true }); if (pwa.registration?.waiting) pwa.applyUpdate(); else pwa.showStatus(i18n.t('navigation.updateRequired')); return; }
  audioPlayer.pause();
  const saved = await profileStore.getExperienceResume(state.activeProfile.pid, position.experience, position.product, position.book);
  let sid = saved?.sid;
  if (!sid) {
    try { const staged = isolatedDestinationSource(product, position.book); const data = await staged.loadExperience(position.experience, { collectionId: position.book }); sid = data.rows[0]?.sid; }
    catch (_) { pwa.showStatus(i18n.t(navigator.onLine ? 'diksoochi.contentUnavailable' : 'diksoochi.offlineUnavailable')); return; }
  }
  if (!sid) return;
  if (await openSavedPosition({ ...position, sid, language: saved?.language || state.language })) { closeOverlays(); pendingContents = null; }
}

function buildChapterList() {
  const model = state.navigationModel;
  const enabledViews = model ? model.views.filter((view) => String(view.enabled) === 'true').sort((a, b) => Number(a.order) - Number(b.order)) : [];
  const select = document.getElementById('navigation-view-select');
  const label = document.getElementById('navigation-view-label');
  label.hidden = enabledViews.length === 0;
  select.hidden = enabledViews.length < 2;
  document.getElementById('navigation-view-text').hidden = enabledViews.length !== 1;
  select.replaceChildren(...enabledViews.map((view) => {
    const option = document.createElement('option');
    option.value = view.view_id;
    option.textContent = (model.viewNames[state.language] || []).find((row) => row.view_id === view.view_id)?.name || (model.viewNames.en || []).find((row) => row.view_id === view.view_id)?.name || view.view_id;
    return option;
  }));
  select.value = state.navigationViewId || '';
  document.getElementById('navigation-view-text').textContent = enabledViews.length === 1 ? select.options[0]?.textContent || '' : '';
  const grouped = model && model.views.find((view) => view.view_id === state.navigationViewId)?.type === 'grouped';
  const title = document.getElementById('chapters-title');
  title.textContent = translate('navigation.contents', 'Contents');
  const groupList = document.getElementById('navigation-groups');
  const list = document.getElementById('chapter-list');
  groupList.hidden = !grouped;
  list.hidden = Boolean(grouped);
  groupList.replaceChildren();
  if (grouped) {
    const view = readNavigationModel(model, state.navigationViewId, state.language);
    const addGroups = (groups, parent, depth = 0) => groups.forEach((group) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'navigation-group';
      wrapper.style.marginInlineStart = `${depth ? 1 : 0}em`;
      const button = document.createElement(group.children.length ? 'div' : 'button');
      if (!group.children.length) button.type = 'button';
      button.className = group.children.length ? 'navigation-group-heading' : 'navigation-group-button';
      if (!group.children.length) button.dataset.groupId = group.group_id;
      if (group.chapter) {
        const iconPath = chapterIconFor(group.chapter);
        if (iconPath) {
          const icon = document.createElement('img');
          icon.className = 'navigation-group-icon'; icon.src = iconPath; icon.alt = '';
          button.append(icon);
        }
      }
      const name = document.createElement('span'); name.textContent = group.name; button.append(name);
      const firstSid = (node) => node.sids[0] || node.children.map(firstSid).find(Boolean);
      button.dataset.sid = firstSid(group) || '';
      wrapper.append(button);
      addGroups(group.children, wrapper, depth + 1);
      parent.append(wrapper);
    });
    addGroups(view.groups, groupList);
    document.getElementById('chapter-trigger').hidden = false;
    document.getElementById('chapters-button').hidden = false;
    return;
  }
  const chapters = [];
  state.dataset.rows.forEach((row, index) => {
    if (!chapters.some((chapter) => chapter.cid === row.cid)) {
      chapters.push({ cid: row.cid, index, en: chapterNameFor(row.cid, 'en'), kn: chapterNameFor(row.cid, 'kn') });
    }
  });
  if (chapters.some((chapter) => Number.isFinite(state.dataset.rows[chapter.index].source.chapterOrder))) chapters.sort((a, b) => (state.dataset.rows[a.index].source.chapterOrder || Infinity) - (state.dataset.rows[b.index].source.chapterOrder || Infinity));
  list.textContent = '';
  chapters.forEach((chapter) => {
    const beginning = state.dataset.rows.findIndex((row) => row.cid === chapter.cid && String(row.snum).toUpperCase() === 'B');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chapter-button';
    button.dataset.cid = chapter.cid;
    button.dataset.index = beginning >= 0 ? beginning : chapter.index;
    const iconPath = chapterIconFor(chapter.cid);
    if (iconPath) {
      const icon = document.createElement('img');
      icon.className = 'chapter-list-icon';
      icon.src = iconPath;
      icon.alt = '';
      button.appendChild(icon);
    }
    const number = document.createElement('span');
    number.className = 'chapter-number';
    number.textContent = chapter.cid;
    const name = document.createElement('span');
    name.className = 'chapter-name';
    name.dataset.en = chapter.en;
    name.dataset.kn = chapter.kn;
    button.append(number, name);
    list.appendChild(button);
  });
  const multiple = chapters.length > 1 || enabledViews.length > 1 || products.some((product) => product.books?.length);
  document.getElementById('chapter-trigger').hidden = !multiple;
  document.getElementById('chapters-button').hidden = !multiple;
}

function collectionText(collection, field) {
  const preferred = collection.localized?.[state.language]?.[field];
  const english = collection.localized?.en?.[field];
  return preferred || english || collection.id;
}

function collectionSymbol(collection) {
  const label = collectionText(collection, 'shortName').trim();
  if (!label) return '•';
  if (globalThis.Intl?.Segmenter) {
    return new Intl.Segmenter(state.language, { granularity: 'grapheme' }).segment(label)[Symbol.iterator]().next().value?.segment || label[0];
  }
  return Array.from(label)[0];
}

function buildCollectionList() {
  const collections = state.dataset.collections || [];
  const multiple = collections.length > 1 && !products.some((product) => product.books?.length);
  document.getElementById('collection-trigger').hidden = !multiple;
  document.getElementById('collections-button').hidden = !multiple;
  const list = document.getElementById('collection-list');
  list.replaceChildren(...collections.map((collection) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'collection-button';
    button.dataset.collectionId = collection.id;
    const name = document.createElement('strong');
    name.textContent = collectionText(collection, 'name');
    const description = document.createElement('span');
    description.textContent = collectionText(collection, 'description');
    button.append(name);
    if (description.textContent && description.textContent !== collection.id) button.append(description);
    return button;
  }));
  updateCollectionUi();
}

function updateCollectionUi() {
  const collections = state.dataset?.collections || [];
  const active = collections.find((collection) => collection.id === state.collectionId);
  const trigger = document.getElementById('collection-trigger');
  const fullName = active ? collectionText(active, 'name') : '';
  document.getElementById('collection-title').textContent = active ? collectionSymbol(active) : '';
  trigger.setAttribute('aria-label', fullName ? `${i18n.t('menu.collections')}: ${fullName}` : i18n.t('menu.collections'));
  trigger.title = fullName ? `${fullName} (B)` : `${i18n.t('menu.collections')} (B)`;
  document.querySelectorAll('.collection-button').forEach((button) => button.classList.toggle('active', button.dataset.collectionId === state.collectionId));
}

async function selectCollection(collectionId) {
  invalidateSavedOpen();
  if (!collectionId || collectionId === state.collectionId) return;
  closeOverlays({ restoreFocus: false });
  showOnly('loading');
  try {
    requestedCollection = collectionId;
    requestedSid = null;
    const dataset = await collectionSource.loadExperience(play, { collectionId });
    await startPlayer(dataset, getExperience(play), { sid: null });
    document.getElementById('collection-trigger').focus();
  } catch (error) {
    showError(error.message);
  }
}

function updateChapterSelection() {
  document.querySelectorAll('.chapter-button').forEach((button) => {
    button.classList.toggle('active', button.dataset.cid === currentRow().cid);
    const name = button.querySelector('.chapter-name');
    name.textContent = name.dataset[state.language] || name.dataset.en;
  });
  const view = state.navigationModel?.views.find((entry) => entry.view_id === state.navigationViewId);
  const groupId = view?.type === 'grouped' ? state.navigationModel.sequences[view.sequence]?.find((row) => row.sid === currentRow()?.sid)?.group_id : null;
  document.querySelectorAll('.navigation-group-button').forEach((button) => {
    const active = button.dataset.groupId === groupId;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'location'); else button.removeAttribute('aria-current');
  });
}

function updateDeviceLayout() {
  const mobile = matchMedia('(hover: none) and (pointer: coarse)').matches || matchMedia('(max-width: 760px)').matches;
  document.documentElement.classList.toggle('mobile-layout', mobile);
  if (!mobile && document.documentElement.classList.contains('immersive')) {
    document.documentElement.classList.remove('immersive');
  }
  syncFullscreenUi();
}

function syncFullscreenUi() {
  const active = Boolean(document.fullscreenElement || document.webkitFullscreenElement)
    || document.documentElement.classList.contains('immersive');
  document.querySelector('#fullscreen-button .top-menu-label').textContent = active ? i18n.t('menu.exitFullscreen') : i18n.t('menu.fullscreen');
  const button = document.getElementById('footer-fullscreen-button');
  button.setAttribute('aria-label', active ? i18n.t('fullscreen.exit') : i18n.t('fullscreen.enter'));
  button.title = (active ? i18n.t('fullscreen.exit') : i18n.t('menu.fullscreen')) + ' (F)';
  button.querySelector('.fullscreen-enter-icon').toggleAttribute('hidden', active);
  button.querySelector('.fullscreen-exit-icon').toggleAttribute('hidden', !active);
}

function handleFullscreenChange() {
  syncFullscreenUi();
  requestAnimationFrame(() => state.renderer?.fitText());
}

async function toggleFullscreen() {
  setMenuOpen(false);
  const root = document.documentElement;
  const activeNative = document.fullscreenElement || document.webkitFullscreenElement;
  if (activeNative) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    if (exit) await Promise.resolve(exit.call(document)).catch(() => {});
    handleFullscreenChange();
    return;
  }
  if (root.classList.contains('immersive')) {
    root.classList.remove('immersive');
    syncFullscreenUi();
    requestAnimationFrame(() => state.renderer?.fitText());
    return;
  }
  const request = root.requestFullscreen || root.webkitRequestFullscreen;
  if (request) {
    try {
      await Promise.resolve(request.call(root));
      handleFullscreenChange();
      return;
    } catch (_) {
      // Fall through to the application-managed fallback.
    }
  }
  root.classList.add('immersive');
  syncFullscreenUi();
  requestAnimationFrame(() => state.renderer?.fitText());
}

function bindEvents() {
  if (state.eventsBound) return;
  state.eventsBound = true;
  document.getElementById('collections-folder-input').addEventListener('change', async (event) => {
    try {
      await collectionSource.selectMediaFiles(event.target.files);
      const dataset = await collectionSource.loadExperience(play);
      await startPlayer(dataset, getExperience(play));
    } catch (error) {
      showDataChooser(error.message || 'The selected collections folder could not be read.');
    }
  });
  document.getElementById('retry-data-button').addEventListener('click', startRequestedExperience);
  document.getElementById('error-home-button').addEventListener('click', goHome);
  document.getElementById('home-collections-input').addEventListener('change', (event) => {
    const input = event.currentTarget;
    const selection = useSelectedCollections(input.files);
    input.value = '';
    return selection;
  });
  document.getElementById('home-collections-button').addEventListener('click', chooseHomeCollections);
  document.getElementById('home-collections-change-button').addEventListener('click', chooseDifferentMediaFolder);
  document.getElementById('home-collections-forget-button').addEventListener('click', forgetRememberedMediaFolder);
  document.querySelectorAll('#continue-journey-link, #experience-detail-action').forEach((link) => link.addEventListener('click', (event) => {
    event.preventDefault();
    openHomeExperience(link);
  }));
  document.getElementById('experience-list').addEventListener('click', (event) => {
    const link = event.target.closest('[data-experience-card]');
    if (!link) return;
    event.preventDefault();
    showHomeExperienceDetail(link);
  });
  document.getElementById('product-list').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-product-id]');
    if (!button || button.dataset.productId === state.activeProductId) return;
    activateProduct(button.dataset.productId);
    if (state.activeProfile) await profileStore.setSelectedProduct(state.activeProfile.pid, button.dataset.productId);
    await startRequestedExperience();
  });
  document.getElementById('book-list').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-book-id]'); if (!button) return;
    mediaBookSelection.set(mediaBookSelectionKey(state.activeProductId), button.dataset.bookId);
    renderBookPills(); renderExperienceCards(); await startRequestedExperience();
  });
  document.getElementById('experience-detail-close').addEventListener('click', () => closeHomeExperienceDetail({ focus: true }));
  updateDeviceLayout();
  document.getElementById('menu-button').addEventListener('click', (event) => { event.stopPropagation(); toggleMenu(); });
  document.getElementById('collection-trigger').addEventListener('click', () => openOverlay('collections-overlay'));
  document.getElementById('collections-button').addEventListener('click', () => openOverlay('collections-overlay'));
  ['contents-product', 'contents-book', 'contents-experience'].forEach((id) => document.getElementById(id).addEventListener('change', (event) => {
    const key = id.slice('contents-'.length); pendingContents[key] = event.target.value;
    if (key === 'product') { pendingContents.book = ''; pendingContents.experience = ''; }
    if (key === 'book') pendingContents.experience = '';
    renderContentsSelectors();
  }));
  document.getElementById('contents-open').addEventListener('click', openPendingContents);
  document.getElementById('chapter-trigger').addEventListener('click', () => openOverlay('chapters-overlay'));
  document.getElementById('goto-button').addEventListener('click', () => openOverlay('goto-overlay'));
  document.getElementById('footer-goto-button').addEventListener('click', () => openOverlay('goto-overlay'));
  document.getElementById('chapters-button').addEventListener('click', () => openOverlay('chapters-overlay'));
  document.getElementById('help-button').addEventListener('click', () => openOverlay('help-overlay'));
  document.getElementById('about-button').addEventListener('click', (event) => { invalidateSavedOpen(); aboutDialog.open(event.currentTarget); });
  document.querySelectorAll('[data-about]').forEach((button) => button.addEventListener('click', (event) => { invalidateSavedOpen(); aboutDialog.open(event.currentTarget); }));
  document.querySelectorAll('[data-analytics-info]').forEach((button) => button.addEventListener('click', () => openOverlay('analytics-info-overlay')));
  document.getElementById('language-button').addEventListener('click', () => openOverlay('language-overlay'));
  document.getElementById('questions-button').addEventListener('click', toggleQuestions);
  document.getElementById('home-button').addEventListener('click', goHome);
  document.getElementById('journey-button').addEventListener('click', openJourneyDetails);
  document.getElementById('journey-details-button').addEventListener('click', openJourneyDetails);
  document.getElementById('journey-back-button').addEventListener('click', returnFromJourney);
  document.querySelectorAll('[data-journey-view]').forEach((button) => button.addEventListener('click', () => setJourneyView(button.dataset.journeyView)));
  ['journey-cards', 'journey-table-body'].forEach((id) => document.getElementById(id).addEventListener('click', (event) => {
    const open = event.target.closest('[data-journey-open]');
    if (open) { event.stopPropagation(); openJourneyRow(open.dataset.journeyOpen, open); return; }
    const item = event.target.closest('[data-journey-key]');
    if (item) toggleJourneyItem(item.dataset.journeyKey);
  }));
  document.querySelectorAll('[data-profile-pill]').forEach((button) => button.addEventListener('click', () => openOverlay('profile-menu-overlay')));
  document.getElementById('profile-preferences-button').addEventListener('click', () => openProfileForm(state.activeProfile, { focusPreferences: true }));
  document.getElementById('switch-manage-profiles-button').addEventListener('click', () => openProfileSelection());
  document.getElementById('edit-profile-button').addEventListener('click', () => openProfileForm(state.activeProfile));
  document.getElementById('add-profile-button').addEventListener('click', () => openProfileForm());
  document.getElementById('profile-selection-back').addEventListener('click', () => {
    showOnly(state.profileReturnView === 'app' && state.dataset ? 'app' : (state.profileReturnView === 'journey-details' ? 'journey-details' : 'diksoochi'));
  });
  document.getElementById('profile-form-cancel').addEventListener('click', () => {
    setInterfaceLanguage(state.activeProfile?.interfaceLanguage || 'en');
    showOnly(state.profileReturnView === 'app' && state.dataset ? 'app' : (state.profileReturnView === 'profile-selection' ? 'profile-selection' : (state.profileReturnView === 'journey-details' ? 'journey-details' : 'diksoochi')));
  });
  document.getElementById('fullscreen-button').addEventListener('click', toggleFullscreen);
  document.getElementById('footer-fullscreen-button').addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', handleFullscreenChange);
  document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
  document.getElementById('language-options').addEventListener('click', (event) => {
    const option = event.target.closest('.language-option');
    if (option) chooseLanguage(option.dataset.language);
  });
  document.addEventListener('click', (event) => { if (!event.target.closest('.top-menu-wrap')) setMenuOpen(false); });
  document.querySelectorAll('.close-dialog').forEach((button) => button.addEventListener('click', closeOverlays));
  document.querySelectorAll('.overlay').forEach((overlay) => overlay.addEventListener('click', (event) => { if (event.target === overlay) closeOverlays(); }));
  document.getElementById('goto-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!goToSid(document.getElementById('goto-input').value)) document.getElementById('goto-error').textContent = i18n.t('goto.notFound');
  });
  document.getElementById('chapter-list').addEventListener('click', (event) => {
    const button = event.target.closest('.chapter-button');
    selectChapterButton(button);
  });
  document.getElementById('navigation-view-select').addEventListener('change', (event) => {
    setNavigationView(event.target.value);
    render({ source: 'navigation_view' });
  });
  document.getElementById('navigation-groups').addEventListener('click', (event) => {
    const button = event.target.closest('.navigation-group-button');
    if (button?.dataset.sid) goToSid(button.dataset.sid);
  });
  document.getElementById('collection-list').addEventListener('click', (event) => {
    const button = event.target.closest('.collection-button');
    if (button) selectCollection(button.dataset.collectionId);
  });
  const rendererRoot = document.getElementById('renderer-root');
  rendererRoot.addEventListener('touchstart', beginSwipe, { passive: true });
  rendererRoot.addEventListener('touchend', finishSwipe, { passive: true });
  rendererRoot.addEventListener('touchcancel', () => { swipe.active = false; }, { passive: true });
  window.addEventListener('resize', () => {
    updateDeviceLayout();
    if (state.renderer) state.renderer.fitText();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForMediaUpdates();
  });
  window.addEventListener('online', () => checkForMediaUpdates());
  window.addEventListener('pageshow', () => checkForMediaUpdates());
  document.addEventListener('keydown', (event) => {
    const contents = document.getElementById('chapters-overlay');
    if (event.key === 'Tab' && !contents.hidden) {
      const controls = [...contents.querySelectorAll('button:not([disabled]), select:not([disabled]), a[href], [tabindex="0"]')].filter((node) => node.getClientRects().length);
      if (controls.length && event.shiftKey && document.activeElement === controls[0]) { event.preventDefault(); controls.at(-1).focus(); return; }
      if (controls.length && !event.shiftKey && document.activeElement === controls.at(-1)) { event.preventDefault(); controls[0].focus(); return; }
    }
    if (event.key === 'Escape' && closeOverlays()) {
      event.preventDefault();
      return;
    }
    if (!document.getElementById('journey-details').hidden && handleJourneyKeydown(event)) return;
    if (!state.dataset || document.getElementById('app').hidden) return;
    const active = document.activeElement;
    const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
    if (event.key === 'Escape') {
      if (closeOverlays()) event.preventDefault();
      else if (!document.getElementById('top-menu').hidden) { setMenuOpen(false); event.preventDefault(); }
      else if (document.documentElement.classList.contains('immersive')) {
        document.documentElement.classList.remove('immersive');
        syncFullscreenUi();
        event.preventDefault();
      }
      return;
    }
    const menu = document.getElementById('top-menu');
    if (!menu.hidden && menu.contains(active)) {
      const menuKey = event.key.toLowerCase();
      if (menuKey === 'm') {
        event.preventDefault(); setMenuOpen(false);
      } else if (menuKey === 'b' && !document.getElementById('collections-button').hidden) {
        event.preventDefault(); openOverlay('collections-overlay');
      } else if (menuKey === 'c') {
        event.preventDefault(); openOverlay('chapters-overlay');
      } else if (menuKey === 'l') {
        event.preventDefault(); openOverlay('language-overlay');
      } else if (menuKey === 'a') {
        event.preventDefault(); goHome();
      } else if (menuKey === 'j') {
        event.preventDefault(); openJourneyDetails();
      } else if (menuKey === 'q' && state.renderer?.supportsQuestions) {
        event.preventDefault(); toggleQuestions();
      } else if (menuKey === 'k') {
        event.preventDefault(); openOverlay('about-overlay');
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault(); moveMenuFocus(event.key === 'ArrowDown' ? 1 : -1);
      } else if (event.key === 'Enter' && active.tagName !== 'SELECT') {
        event.preventDefault(); active.click();
      }
      return;
    }
    const chaptersOverlay = document.getElementById('chapters-overlay');
    if (!chaptersOverlay.hidden) {
      if (active?.tagName === 'SELECT') return;
      if (!document.getElementById('navigation-groups').hidden) {
        if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
          const buttons = [...document.querySelectorAll('.navigation-group-button')];
          const index = Math.max(0, buttons.indexOf(active));
          const next = Math.min(buttons.length - 1, Math.max(0, index + (event.key === 'ArrowDown' ? 1 : -1)));
          if (buttons[next]) { event.preventDefault(); buttons[next].focus(); }
        }
        return;
      }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
        event.preventDefault(); moveChapterFocus(event.key);
      } else if (event.key === 'Enter' && active.classList.contains('chapter-button')) {
        event.preventDefault(); selectChapterButton(active);
      }
      return;
    }
    const collectionsOverlay = document.getElementById('collections-overlay');
    if (!collectionsOverlay.hidden) {
      const options = Array.from(document.querySelectorAll('.collection-button'));
      const current = Math.max(0, options.indexOf(active));
      if (event.key === 'ArrowUp' || event.key === 'ArrowLeft' || event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        const offset = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1;
        options[(current + offset + options.length) % options.length]?.focus();
      } else if (event.key === 'Enter' && active.classList.contains('collection-button')) {
        event.preventDefault(); selectCollection(active.dataset.collectionId);
      }
      return;
    }
    const languageOverlay = document.getElementById('language-overlay');
    if (!languageOverlay.hidden) {
      const options = Array.from(document.querySelectorAll('.language-option'));
      const current = Math.max(0, options.indexOf(active));
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault(); options[(current + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length].focus();
      } else if (event.key === 'Enter' && active.classList.contains('language-option')) {
        event.preventDefault(); chooseLanguage(active.dataset.language);
      }
      return;
    }
    if (typing || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (event.key === 'ArrowLeft') { event.preventDefault(); navigate(-1); }
    else if (event.key === 'ArrowRight') { event.preventDefault(); navigate(1); }
    else if (event.key === ' ' || key === 'p') { event.preventDefault(); audioPlayer.toggle(); }
    else if (key === 'g') { event.preventDefault(); openOverlay('goto-overlay'); }
    else if (key === 'b' && !document.getElementById('collections-button').hidden) { event.preventDefault(); openOverlay('collections-overlay'); }
    else if (key === 'c' && !document.getElementById('chapters-button').hidden) { event.preventDefault(); openOverlay('chapters-overlay'); }
    else if (key === 'l') { event.preventDefault(); openOverlay('language-overlay'); }
    else if (key === 'a') { event.preventDefault(); goHome(); }
    else if (key === 'j') { event.preventDefault(); openJourneyDetails(); }
    else if (key === 'f') { event.preventDefault(); toggleFullscreen(); }
    else if (key === 'h') { event.preventDefault(); openOverlay('help-overlay'); }
    else if (key === 'k') { event.preventDefault(); openOverlay('about-overlay'); }
    else if (key === 'm') { event.preventDefault(); toggleMenu(); }
    else if (key === 'q' && state.renderer?.supportsQuestions) { event.preventDefault(); toggleQuestions(); }
  });
}

applyPlatformBranding();
i18n.apply();
renderExperienceCards();
renderProductPills();
bindEvents();
versionHistoryStore.recordSeen(appVersion).catch(() => {});
if (pwa.restoreRequiredUpdate()) { showOnly('required-update'); pwa.recheckRequiredUpdate(); }
pwa.start();
checkPlayerVersion().then(async (current) => {
  if (!current) return;
  await restoreRememberedMediaFolder();
  initializeProfiles();
});
