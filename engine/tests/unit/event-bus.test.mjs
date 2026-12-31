import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../../js/events/event-bus.js';
import { ResumeAdapter } from '../../js/events/resume-adapter.js';
import { DiksoochiAdapter } from '../../js/events/diksoochi-adapter.js';
import { ClarityAdapter } from '../../js/events/clarity-adapter.js';
import { GoogleAnalyticsAdapter } from '../../js/events/google-analytics-adapter.js';
import { SentryAdapter } from '../../js/events/sentry-adapter.js';
import { ageBand, profileAnalyticsContext } from '../../js/events/profile-analytics.js';

test('event adapters are isolated and resume records are allowlisted', async () => {
  const resumes = new Map();
  const adapterErrors = [];
  const observed = [];
  const bus = new EventBus({
    appVersion: 'test-version',
    contextProvider: () => ({ online: true, displayMode: 'browser' }),
    onAdapterError: (failure) => adapterErrors.push(failure)
  });
  bus.subscribe(new ResumeAdapter({ store: { async saveResume(record) { resumes.set(record.pid, structuredClone(record)); } } }));
  bus.subscribe(new ClarityAdapter());
  bus.subscribe(new SentryAdapter());
  bus.subscribe({ id: 'observer', handle: (event) => observed.push(event) });
  bus.subscribe({ id: 'broken', handle: () => { throw new Error('adapter failure'); } });

  const event = bus.emit('location_changed', {
    profileId: 7,
    anonymousProfileId: 'anonymous-only',
    context: { experience: 'gita-700', sid: '6.7', chapter: '6', language: 'kn' },
    details: { source: 'next' }
  });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(event.context.appVersion, 'test-version');
  assert.equal(observed.length, 1);
  assert.equal(adapterErrors.length, 1);
  assert.deepEqual(resumes.get(7), {
    pid: 7, view: 'experience', experience: 'gita-700', sid: '6.7', language: 'kn', savedAt: event.occurredAt
  });
  assert.equal('anonymousProfileId' in resumes.get(7), false);
});

test('event schema rejects unknown and incomplete events', () => {
  const bus = new EventBus();
  assert.throws(() => bus.emit('unknown_event'), /Unknown Gitaverse event/);
  assert.throws(() => bus.emit('location_changed', { profileId: 7, context: { experience: 'gita-700' } }), /requires experience and sid/);
  assert.throws(() => bus.emit('gita_sara_view_changed', { details: { view: 'questions and private content' } }), /approved view/);
  assert.equal(bus.emit('gita_sara_view_changed', { details: { view: 'two_panel' } }).details.view, 'two_panel');
});

test('local adapters retain canonical string Profile IDs without exposing them to analytics', async () => {
  const saved = [];
  const bus = new EventBus();
  bus.subscribe(new ResumeAdapter({ store: { async saveResume(record) { saved.push(record); } } }));
  const event = bus.emit('home_opened', { profileId: 'GJ-PHGK-GZZ1', context: { language: 'en' } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(event.profileId, 'GJ-PHGK-GZZ1');
  assert.equal(saved[0].pid, 'GJ-PHGK-GZZ1');
});

test('Diksoochi records only meaningful engagement thresholds without storing an event queue', async () => {
  const records = [];
  const adapter = new DiksoochiAdapter({ store: { async recordDiksoochiEngagement(record) { records.push(record); } } });
  const bus = new EventBus({ appVersion: 'test-version' });
  bus.subscribe(adapter);
  bus.emit('verse_viewed', { profileId: 4, context: { experience: 'gita-700', sid: '8.3', chapter: '8' } });
  const event = bus.emit('verse_engaged_10s', { profileId: 4, context: { experience: 'gita-700', sid: '8.3', chapter: '8' } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(records, [{
    pid: 4, experience: 'gita-700', sid: '8.3', chapter: '8', seconds: 10, occurredAt: event.occurredAt
  }]);
});

test('profile analytics retains the privacy age-band decisions', () => {
  const now = new Date('2026-09-26T00:00:00Z');
  assert.equal(ageBand('', now), 'missing');
  assert.equal(ageBand('not-a-date', now), 'missing');
  assert.equal(ageBand('2020-01-01', now), 'unknown');
  assert.equal(ageBand('2010-10-01', now), '13-17');
  assert.equal(ageBand('2001-09-26', now), '25-34');
  assert.deepEqual(profileAnalyticsContext({ dob: '1980-01-01', gender: 'self-described', interfaceLanguage: 'kn', contentLanguage: 'en' }, now), {
    ageBand: '45-54', genderGroup: 'self_described', profileLanguage: 'kn'
  });
});

test('Clarity receives only allowlisted analytics values', () => {
  const scripts = [];
  const target = {};
  const clarity = new ClarityAdapter({
    projectId: 'test123',
    target,
    documentRef: {
      head: { appendChild: (script) => scripts.push(script) },
      createElement: () => ({ dataset: {} }),
      querySelector: () => null
    }
  });
  clarity.initialize({ appVersion: '1.test', displayMode: 'standalone' });
  clarity.handle({
    event: 'verse_viewed',
    context: { ageBand: '25-34', genderGroup: 'female', profileLanguage: 'kn', experience: 'gita-700', language: 'kn', appVersion: '1.test', displayMode: 'browser' },
    details: {}, profileId: 99, anonymousProfileId: 'must-not-be-sent'
  });
  const calls = target.clarity.q.map((args) => Array.from(args));
  assert.equal(scripts[0].src, 'https://www.clarity.ms/tag/test123');
  assert.ok(calls.some((call) => call[0] === 'event' && call[1] === 'verse_viewed'));
  assert.ok(calls.some((call) => call[0] === 'set' && call[1] === 'app_version' && call[2] === '1.test'));
  assert.equal(JSON.stringify(calls).includes('must-not-be-sent'), false);
  assert.equal(JSON.stringify(calls).includes('99'), false);
});

test('Clarity identifies an analytics PID only when explicitly set', () => {
  const target = {};
  const clarity = new ClarityAdapter({
    projectId: 'test123', target,
    documentRef: { head: { appendChild() {} }, createElement: () => ({ dataset: {} }), querySelector: () => null }
  });
  clarity.setProfileIdentity('analytics-7k3m');
  clarity.setProfileIdentity('');
  const calls = target.clarity.q.map((args) => Array.from(args));
  assert.deepEqual(calls.filter((call) => call[0] === 'identify'), [['identify', 'analytics-7k3m']]);
  assert.equal(JSON.stringify(calls).includes('GJ-'), false);
});

test('Clarity receives the Gita Sara view-change event without panel content', () => {
  const target = {};
  const clarity = new ClarityAdapter({
    projectId: 'test123', target,
    documentRef: { head: { appendChild() {} }, createElement: () => ({ dataset: {} }), querySelector: () => null }
  });
  clarity.handle({
    event: 'gita_sara_view_changed',
    context: { ageBand: '35-44', experience: 'gita-sara', appVersion: '1.test' },
    details: { view: 'two_panel' }
  });
  const calls = target.clarity.q.map((args) => Array.from(args));
  assert.ok(calls.some((call) => call[0] === 'event' && call[1] === 'gita_sara_view_changed'));
  assert.ok(calls.some((call) => call[0] === 'set' && call[1] === 'gita_sara_view' && call[2] === 'two_panel'));
  assert.equal(JSON.stringify(calls).includes('question'), false);
});

test('Clarity captures the privacy-safe PWA update lifecycle without a profile', () => {
  const target = {};
  const clarity = new ClarityAdapter({
    projectId: 'test123', target,
    documentRef: { head: { appendChild() {} }, createElement: () => ({ dataset: {} }), querySelector: () => null }
  });
  clarity.handle({
    event: 'pwa_update_completed',
    context: { appVersion: '1.01Oct2026-090000', displayMode: 'standalone' },
    details: { fromVersion: '1.01Oct2026-080000', toVersion: '1.01Oct2026-090000', result: 'completed' }
  });
  const calls = target.clarity.q.map((args) => Array.from(args));
  assert.ok(calls.some((call) => call[0] === 'event' && call[1] === 'pwa_update_completed'));
  assert.ok(calls.some((call) => call[0] === 'set' && call[1] === 'update_from_version' && call[2] === '1.01Oct2026-080000'));
  assert.ok(calls.some((call) => call[0] === 'set' && call[1] === 'update_to_version' && call[2] === '1.01Oct2026-090000'));
});

test('Rachana events use the shared Clarity adapter without profile identifiers', () => {
  const target = {};
  const clarity = new ClarityAdapter({
    projectId: 'test123',
    target,
    documentRef: { head: { appendChild() {} }, createElement: () => ({ dataset: {} }), querySelector: () => null }
  });
  clarity.handle({
    event: 'rachana_page_viewed',
    context: { ageBand: '35-44', genderGroup: 'not_said', profileLanguage: 'en', appVersion: '1.test', displayMode: 'browser', surface: 'rachana', documentationPage: 'gita-700' },
    details: { route: 'gita-700' }, profileId: 7, anonymousProfileId: 'private-id'
  });
  const calls = target.clarity.q.map((args) => Array.from(args));
  assert.ok(calls.some((call) => call[0] === 'set' && call[1] === 'surface' && call[2] === 'rachana'));
  assert.ok(calls.some((call) => call[0] === 'set' && call[1] === 'rachana_page' && call[2] === 'gita-700'));
  assert.ok(calls.some((call) => call[0] === 'event' && call[1] === 'rachana_page_viewed'));
  assert.equal(JSON.stringify(calls).includes('private-id'), false);
});

test('Google Analytics is disabled without a valid GA4 measurement ID', () => {
  const target = {};
  const adapter = new GoogleAnalyticsAdapter({ measurementId: 'not-ga4', target });
  assert.equal(adapter.enabled, false);
  adapter.initialize({ appVersion: '1.test', displayMode: 'browser' });
  assert.equal(target.gtag, undefined);
});

test('Google Analytics receives only the shared privacy-safe projection', () => {
  const scripts = [];
  const target = {};
  const adapter = new GoogleAnalyticsAdapter({
    measurementId: 'G-TEST123', target,
    locationRef: { protocol: 'https:', origin: 'https://mygita.gitajyoti.org', href: 'https://mygita.gitajyoti.org/?pid=99&name=Private' },
    documentRef: { head: { appendChild: (script) => scripts.push(script) }, createElement: () => ({ dataset: {} }), querySelector: () => null }
  });
  adapter.initialize({ appVersion: '1.test', displayMode: 'standalone' });
  adapter.handle({
    event: 'location_changed',
    context: { ageBand: '25-34', genderGroup: 'female', profileLanguage: 'kn', language: 'kn', distribution: 'sukta', experience: 'sukta-chant', sid: '1.B', chapter: '1', appVersion: '1.test', displayMode: 'standalone' },
    details: { source: 'next', privateNote: 'must-not-be-sent' }, profileId: 99, anonymousProfileId: 'must-not-be-sent'
  });
  const calls = target.dataLayer.map((args) => Array.from(args));
  assert.equal(scripts[0].src, 'https://www.googletagmanager.com/gtag/js?id=G-TEST123');
  assert.ok(calls.some((call) => call[0] === 'config' && call[1] === 'G-TEST123' && call[2].send_page_view === false));
  const navigation = calls.find((call) => call[0] === 'event' && call[1] === 'verse_navigated');
  assert.equal(navigation[2].navigation_source, 'next');
  assert.equal(navigation[2].verse_id, '1.B');
  assert.equal('age_band' in navigation[2], false);
  assert.equal('gender_group' in navigation[2], false);
  assert.equal(JSON.stringify(calls).includes('must-not-be-sent'), false);
  assert.equal(JSON.stringify(calls).includes('Private'), false);
  // The initialization Date can contain these digits in its milliseconds.
  // Profile IDs must be absent from the configuration and event payloads.
  calls.push(['js', new Date('2026-01-01T00:00:00.099Z')]);
  assert.equal(JSON.stringify(calls.filter((call) => call[0] !== 'js')).includes('99'), false);
});

test('Google Analytics configures only the supplied analytics PID as its user identity', () => {
  const target = {};
  const adapter = new GoogleAnalyticsAdapter({
    measurementId: 'G-TEST123', target,
    documentRef: { head: { appendChild() {} }, createElement: () => ({ dataset: {} }), querySelector: () => null }
  });
  adapter.initialize({ appVersion: '1.test', displayMode: 'browser' });
  adapter.setProfileIdentity('analytics-7k3m');
  const calls = target.dataLayer.map((args) => Array.from(args));
  assert.ok(calls.some((call) => call[0] === 'config' && call[2].user_id === 'analytics-7k3m'));
  assert.equal(JSON.stringify(calls).includes('GJ-'), false);
});

test('Google Analytics emits sanitized manual SPA page views without query parameters', () => {
  const target = {};
  const adapter = new GoogleAnalyticsAdapter({
    measurementId: 'G-TEST123', target,
    locationRef: { protocol: 'https:', origin: 'https://mygita.gitajyoti.org', href: 'https://mygita.gitajyoti.org/?pid=99' },
    documentRef: { head: { appendChild() {} }, createElement: () => ({ dataset: {} }), querySelector: () => null }
  });
  adapter.handle({ event: 'experience_selected', context: { experience: 'gita-yoga', appVersion: '1.test', displayMode: 'browser' }, details: {} });
  const calls = target.dataLayer.map((args) => Array.from(args));
  const pageView = calls.find((call) => call[0] === 'event' && call[1] === 'page_view');
  assert.equal(pageView[2].page_location, 'https://mygita.gitajyoti.org/experience/gita-yoga');
  assert.equal(pageView[2].page_location.includes('?'), false);
});

test('Stage B adapters keep book identity and profile generation out of analytics context', async () => {
  const resumes = []; const history = [];
  const profile = { pid: 'GJ-1', createdAt: '2026-01-01T00:00:00Z' };
  const location = { product: 'sukta', book: 'purusha-sukta' };
  const bus = new EventBus();
  bus.subscribe(new ResumeAdapter({ store: { async saveStageBResume(row) { resumes.push(row); } }, profileProvider: () => profile, locationProvider: () => location }));
  bus.subscribe(new DiksoochiAdapter({ store: { async recordStageBEngagement(row) { history.push(row); } }, profileProvider: () => profile, locationProvider: () => location }));
  bus.emit('location_changed', { profileId: 'GJ-1', context: { experience:'sukta-chant', sid:'1.1', chapter:'1', language:'en' } });
  bus.emit('verse_engaged_10s', { profileId: 'GJ-1', context: { experience:'sukta-chant', sid:'1.1', chapter:'1', language:'en' } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(resumes[0].book, 'purusha-sukta'); assert.equal(history[0].book, 'purusha-sukta');
  assert.equal(resumes[0].profileCreatedAt, profile.createdAt); assert.equal(history[0].profileCreatedAt, profile.createdAt);
});
