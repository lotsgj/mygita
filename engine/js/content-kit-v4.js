// Content-Kit 4: pure variant contracts, resolution, coverage and plan shapes.
// Runtime joins and publication live in content-kit.js and consume this same contract.
import { CONTENT_KIT_V4_VERSION } from './content-kit-v4-version.js';

export const KIT_API = 4;
export const KIT_VERSION = CONTENT_KIT_V4_VERSION;
// The standalone bundle replaces this marker with a reproducible source hash.
export const KIT_BUILD = 'source';

const attribute = (type, options = {}) => Object.freeze({ type, ...options });
const part = (representation, key, semanticAttributes = [], renditionAttributes = [], options = {}) => Object.freeze({
  representation,
  key: Object.freeze([...key]),
  semanticAttributes: Object.freeze([...semanticAttributes]),
  renditionAttributes: Object.freeze([...renditionAttributes]),
  ...options
});

export const SPECIAL_ATTRIBUTE_VALUES = Object.freeze({
  any: 'Matches every requested value below an exact match.',
  none: 'Has no value; matches only an explicit none fallback or an indifferent request.'
});

export const LABELS = Object.freeze({
  contentTypes: Object.freeze({ verse: 'Verse', question: 'Question', image: 'Image', audio: 'Audio', video: 'Video', deck: 'Deck' }),
  parts: Object.freeze({ text: 'Text', metadata: 'Metadata', image: 'Image', recording: 'Recording', segments: 'Segments', presentation: 'Presentation', 'collection-metadata': 'Collection metadata' }),
  attributes: Object.freeze({ languages: 'Languages', voice: 'Voice', mode: 'Mode', theme: 'Theme', subtitles: 'Subtitles', format: 'Format', quality: 'Quality', width: 'Width', height: 'Height', resolution: 'Resolution', bitrate: 'Bitrate', sample_rate: 'Sample rate' }),
  values: Object.freeze({ none: 'No value', any: 'Any value', chant: 'Chant', learn: 'Learn', recite: 'Recite', light: 'Light', dark: 'Dark' }),
  fields: Object.freeze({ collection_id: 'Collection ID', variant_id: 'Variant ID', rendition_id: 'Rendition ID', content_url: 'Content file', default_variant_id: 'Default variant', contributors: 'Contributors', contributor_id: 'Contributor ID', roles: 'Roles', portrait_url: 'Portrait path', license: 'License', source: 'Source', title: 'Title', short_name: 'Short name', description: 'Description', attribution: 'Attribution', sid: 'Verse ID', order: 'Order', item_key: 'Item key', binding_slot_id: 'Binding slot ID' })
});

export const ATTRIBUTES = Object.freeze({
  languages: attribute('ordered-language-list', { registry: 'languages', reserved: ['none'] }),
  // A recording can credit several people. The order is meaningful: lead first.
  voice: attribute('ordered-registry-list', { registry: 'contributors', reserved: ['none', 'any'] }),
  mode: attribute('enum', { values: ['chant', 'learn', 'recite'] }),
  theme: attribute('enum', { values: ['light', 'dark', 'any'] }),
  subtitles: attribute('ordered-language-list', { registry: 'languages', reserved: ['none'] }),
  format: attribute('enum', { values: ['webp', 'png', 'svg', 'jpg', 'mp3', 'ogg', 'opus', 'mp4', 'webm', 'json'] }),
  quality: attribute('string', { optional: true }),
  width: attribute('integer', { optional: true, minimum: 1 }),
  height: attribute('integer', { optional: true, minimum: 1 }),
  resolution: attribute('string', { optional: true }),
  bitrate: attribute('integer', { optional: true, minimum: 1 }),
  sample_rate: attribute('integer', { optional: true, minimum: 1 })
});

const collectionMetadata = part('file', ['collection_id'], ['languages'], [], {
  fields: Object.freeze(['title', 'short_name', 'description', 'attribution'])
});

export const CONTENT_TYPES = Object.freeze({
  verse: Object.freeze({ parts: Object.freeze({
    text: part('file', ['sid'], ['languages']),
    'collection-metadata': collectionMetadata
  }) }),
  question: Object.freeze({ parts: Object.freeze({
    text: part('file', ['sid', 'order'], ['languages']),
    'collection-metadata': collectionMetadata
  }) }),
  image: Object.freeze({ parts: Object.freeze({
    image: part('records', ['sid', 'order'], ['languages', 'theme'], ['format', 'quality', 'width', 'height']),
    metadata: part('file', ['sid', 'order'], ['languages'], [], { fields: Object.freeze(['alt_text', 'caption']) }),
    'collection-metadata': collectionMetadata
  }) }),
  audio: Object.freeze({ parts: Object.freeze({
    recording: part('records', ['sid', 'order'], ['languages', 'voice', 'mode'], ['format', 'quality', 'bitrate', 'sample_rate']),
    segments: part('records', ['segment_id'], [], [], { vocabulary: 'cue-purposes', timingPerRendition: true }),
    'collection-metadata': collectionMetadata
  }) }),
  video: Object.freeze({ parts: Object.freeze({
    recording: part('records', ['sid', 'order'], ['languages', 'subtitles'], ['format', 'quality', 'resolution', 'bitrate']),
    segments: part('records', ['segment_id'], [], [], { vocabulary: 'cue-purposes', timingPerRendition: true }),
    'collection-metadata': collectionMetadata
  }) }),
  deck: Object.freeze({ parts: Object.freeze({
    presentation: part('records', ['sid', 'order'], ['languages'], ['format']),
    segments: part('records', ['segment_id'], [], [], { vocabulary: 'cue-purposes', timingPerRendition: true }),
    'collection-metadata': collectionMetadata
  }) })
});

export const REGISTRIES = Object.freeze({
  collections: Object.freeze({ key: ['collection_id'], fields: ['collection_id', 'contributors', 'license', 'source'] }),
  variants: Object.freeze({ key: ['collection_id', 'variant_id'], referenceField: 'content_url', layout: 'registry/<type>/<part>-variants.csv' }),
  renditions: Object.freeze({ key: ['collection_id', 'variant_id', 'rendition_id'], layout: 'registry/<type>/<part>-renditions.csv' }),
  defaults: Object.freeze({ key: ['collection_id', 'part'], fields: ['collection_id', 'part', 'default_variant_id'], layout: 'registry/<type>/defaults.csv' }),
  contributors: Object.freeze({ scope: 'media', key: ['contributor_id'], fields: ['contributor_id', 'name', 'roles', 'portrait_url'], portrait: Object.freeze({ role: 'acharya', logicalPath: 'image/profile/acharya/<contributor_id>-<n>.(webp|png)', mimeTypes: ['image/webp', 'image/png'] }) }),
  cuePurposes: Object.freeze({ scope: 'media', key: ['cue_id', 'language'] })
});

export const IDENTIFIERS = Object.freeze({
  collection: Object.freeze({ scope: ['book_id', 'content_type', 'collection_id'] }),
  part: Object.freeze({ scope: ['content_type', 'part'] }),
  variant: Object.freeze({ scope: ['book_id', 'content_type', 'collection_id', 'part', 'variant_id'] }),
  rendition: Object.freeze({ scope: ['book_id', 'content_type', 'collection_id', 'part', 'variant_id', 'rendition_id'] }),
  bindingSlot: Object.freeze({ scope: ['product_id', 'experience_id', 'binding_slot_id'] }),
  contributor: Object.freeze({ scope: ['media', 'contributor_id'] }),
  cuePurpose: Object.freeze({ scope: ['media', 'cue_id'] })
});

// Item keys are stable, human-readable identities. Compound keys use a colon in
// declared component order (for example question 1.1 order 2 is `1.1:2`).
export const ITEM_KEYS = Object.freeze({
  verse: Object.freeze({ text: Object.freeze(['sid']), 'collection-metadata': Object.freeze(['collection_id']) }),
  question: Object.freeze({ text: Object.freeze(['sid', 'order']), 'collection-metadata': Object.freeze(['collection_id']) }),
  image: Object.freeze({ image: Object.freeze(['sid', 'order']), metadata: Object.freeze(['sid', 'order']), 'collection-metadata': Object.freeze(['collection_id']) }),
  audio: Object.freeze({ recording: Object.freeze(['sid', 'order']), segments: Object.freeze(['segment_id']), 'collection-metadata': Object.freeze(['collection_id']) }),
  video: Object.freeze({ recording: Object.freeze(['sid', 'order']), segments: Object.freeze(['segment_id']), 'collection-metadata': Object.freeze(['collection_id']) }),
  deck: Object.freeze({ presentation: Object.freeze(['sid', 'order']), segments: Object.freeze(['segment_id']), 'collection-metadata': Object.freeze(['collection_id']) })
});
export const EXPECTED_KEY_AUTHORITY = 'The default variant of each part defines that part\'s expected_keys; coverage compares every other variant with that set.';

export const COMPOSITION_CONTRACT = Object.freeze({
  key: Object.freeze(['owner_key', 'order', 'binding_slot_id']),
  fields: Object.freeze(['owner_key', 'order', 'binding_slot_id', 'book_id', 'content_type', 'collection_id', 'item_key']),
  selectsVariant: false
});

export const PLAN_STAGES = Object.freeze(['asset', 'inventory', 'content', 'registry', 'manifest', 'catalog', 'media.ver']);

function clone(value) { return JSON.parse(JSON.stringify(value)); }
function fail(message, details = {}) { throw Object.assign(new Error(message), details); }
function contentPart(contentType, partId) {
  const definition = CONTENT_TYPES[contentType]?.parts?.[partId];
  if (!definition) fail(`Unknown Content-Kit 4 part ${contentType}/${partId}.`, { contentType, part: partId });
  return definition;
}
function scalar(value) { return Array.isArray(value) && value.length === 1 ? value[0] : value; }
function sameValue(left, right) { return JSON.stringify(left) === JSON.stringify(right); }
function validateAttribute(name, value, registries = {}) {
  const definition = ATTRIBUTES[name];
  if (!definition) fail(`Unknown Content-Kit 4 attribute ${name}.`, { attribute: name });
  if (definition.type === 'ordered-language-list') {
    if (value === 'none') return;
    if (!Array.isArray(value) || !value.length || value.some((entry) => typeof entry !== 'string' || !entry)) fail(`${name} must be a non-empty ordered list.`, { attribute: name });
    if (value.includes('none')) fail(`${name} uses none only on its own.`, { attribute: name });
    const allowed = registries.languages;
    if (allowed && value.some((entry) => !allowed.includes(entry))) fail(`${name} contains an unknown language.`, { attribute: name });
  } else if (definition.type === 'enum' && !definition.values.includes(value)) fail(`${name} has invalid value ${value}.`, { attribute: name });
  else if (definition.type === 'ordered-registry-list') {
    if (definition.reserved?.includes(value)) return;
    if (!Array.isArray(value) || !value.length || value.some((entry) => typeof entry !== 'string' || !entry)) fail(`${name} must be a non-empty ordered list.`, { attribute: name });
    if (value.some((entry) => definition.reserved?.includes(entry))) fail(`${name} uses reserved values only on their own.`, { attribute: name });
    const allowed = registries[definition.registry];
    if (allowed && value.some((entry) => !allowed.includes(entry))) fail(`${name} references an unknown ${definition.registry} value.`, { attribute: name });
  } else if (definition.type === 'registry-reference' && !definition.reserved?.includes(value)) {
    const allowed = registries[definition.registry];
    if (allowed && !allowed.includes(value)) fail(`${name} references unknown ${definition.registry} value ${value}.`, { attribute: name });
    if (typeof value !== 'string' || !value) fail(`${name} requires a registry identifier.`, { attribute: name });
  } else if (definition.type === 'integer' && (!Number.isInteger(value) || value < (definition.minimum || 0))) fail(`${name} must be an integer.`, { attribute: name });
  else if (definition.type === 'string' && typeof value !== 'string') fail(`${name} must be text.`, { attribute: name });
}

export function describe() {
  return Object.freeze({
    api: KIT_API,
    version: KIT_VERSION,
    build: KIT_BUILD,
    specialValues: SPECIAL_ATTRIBUTE_VALUES,
    labels: LABELS,
    attributes: ATTRIBUTES,
    contentTypes: CONTENT_TYPES,
    registries: REGISTRIES,
    identifiers: IDENTIFIERS,
    itemKeys: ITEM_KEYS,
    expectedKeyAuthority: EXPECTED_KEY_AUTHORITY,
    composition: COMPOSITION_CONTRACT,
    planStages: PLAN_STAGES
  });
}

export function validateVariant(contentType, partId, variant, registries = {}) {
  const definition = contentPart(contentType, partId);
  if (!variant?.variant_id || !variant?.collection_id) fail('A variant requires collection_id and variant_id.', { variant });
  const attributes = variant.attributes || {};
  const unexpected = Object.keys(attributes).filter((name) => !definition.semanticAttributes.includes(name));
  if (unexpected.length) fail(`${contentType}/${partId} does not support ${unexpected.join(', ')}.`, { variantId: variant.variant_id });
  for (const name of definition.semanticAttributes) {
    if (!(name in attributes)) fail(`${variant.variant_id} must declare ${name}; use an explicit none or any value where supported.`, { variantId: variant.variant_id, attribute: name });
    validateAttribute(name, attributes[name], registries);
  }
  if (typeof variant.content_url !== 'string' || !variant.content_url) fail(`${variant.variant_id} requires content_url.`, { variantId: variant.variant_id });
  return Object.freeze({ ...clone(variant), representation: definition.representation });
}

function preferenceRank(candidate, requested, definition = null) {
  if (!requested?.length) return { compatible: true, score: 0, priority: [0, 0], kind: 'indifferent' };
  const wildcard = requested.findIndex((value) => value === 'any');
  const exact = definition?.type === 'ordered-registry-list' && Array.isArray(candidate)
    ? requested.findIndex((value) => candidate.includes(value))
    : requested.findIndex((value) => sameValue(candidate, value));
  if (exact >= 0 && exact !== wildcard) return { compatible: true, score: 1000 - exact * 20, priority: [3, -exact], kind: exact ? 'fallback' : 'exact' };
  if (scalar(candidate) === 'any' && !(wildcard === 0 && requested.length === 1)) return { compatible: true, score: 500, priority: [1, 0], kind: 'any' };
  if (wildcard >= 0) return { compatible: true, score: 0, priority: [0, -wildcard], kind: 'indifferent' };
  if (scalar(candidate) === 'any') return { compatible: true, score: 500, priority: [1, 0], kind: 'any' };
  return { compatible: false, score: -1, priority: [-1, 0], kind: scalar(candidate) === 'none' ? 'none-not-requested' : 'mismatch' };
}
const itemIndexes = new WeakMap();
function itemFor(variant, key) {
  if (key == null) return null;
  let index = itemIndexes.get(variant);
  if (!index) {
    index = new Map((variant.items || []).map((item) => [String(item.key), item]));
    itemIndexes.set(variant, index);
  }
  return index.get(String(key)) || null;
}
function supportedRenditions(item, request) {
  const formats = request.capabilities?.formats || [];
  const available = request.availability?.assets ? new Set(request.availability.assets) : null;
  return (item?.renditions || []).filter((rendition) => (!formats.length || formats.includes(rendition.format)) && (!available || !rendition.asset || available.has(rendition.asset)));
}
function chooseRendition(item, request) {
  const candidates = supportedRenditions(item, request);
  const preferred = request.renditionPreferences?.format || [];
  candidates.sort((left, right) => {
    const a = preferred.indexOf(left.format); const b = preferred.indexOf(right.format);
    const ar = a < 0 ? preferred.length : a; const br = b < 0 ? preferred.length : b;
    return ar - br || Number(left.order || 0) - Number(right.order || 0) || String(left.rendition_id).localeCompare(String(right.rendition_id));
  });
  return candidates[0] || null;
}

export function resolveVariant(collection, request = {}) {
  const partId = request.part; const definition = contentPart(collection.content_type, partId);
  const partValue = collection.parts?.[partId];
  if (!partValue) fail(`${collection.collection_id} has no ${partId} part.`, { collectionId: collection.collection_id, part: partId });
  const considered = [];
  for (const variant of partValue.variants || []) {
    const item = itemFor(variant, request.key);
    if (request.key != null && !item) { considered.push({ variant_id: variant.variant_id, compatible: false, reason: 'missing-key' }); continue; }
    let score = 0; const priority = []; const matched = []; const fallback = []; let compatible = true;
    for (const name of definition.semanticAttributes) {
      const rank = preferenceRank(variant.attributes?.[name], request.preferences?.[name], ATTRIBUTES[name]);
      if (!rank.compatible) { compatible = false; fallback.push(`${name}:${rank.kind}`); break; }
      score += rank.score;
      priority.push(rank.priority);
      (rank.kind === 'exact' ? matched : fallback).push(`${name}:${rank.kind}`);
    }
    const rendition = compatible ? chooseRendition(item, request) : null;
    if (compatible && item?.renditions?.length && !rendition) { compatible = false; fallback.push('rendition:unsupported'); }
    considered.push({ variant_id: variant.variant_id, compatible, score, priority, isDefault: variant.variant_id === partValue.default_variant_id, matched, fallback, item, rendition });
  }
  const eligible = considered.filter((entry) => entry.compatible).sort((left, right) => {
    const length = Math.max(left.priority.length, right.priority.length);
    for (let index = 0; index < length; index += 1) {
      const a = left.priority[index] || [0, 0]; const b = right.priority[index] || [0, 0];
      if (a[0] !== b[0]) return b[0] - a[0];
      if (a[1] !== b[1]) return b[1] - a[1];
    }
    return Number(right.isDefault) - Number(left.isDefault) || String(left.variant_id).localeCompare(String(right.variant_id));
  });
  const chosen = eligible[0];
  if (!chosen) return Object.freeze({ variant: null, item: null, rendition: null, reason: Object.freeze({ matched: [], fallback: ['no-compatible-variant'] }), considered: Object.freeze(clone(considered)) });
  const variant = partValue.variants.find((entry) => entry.variant_id === chosen.variant_id);
  return Object.freeze({
    variant: Object.freeze(clone(variant)), item: chosen.item ? Object.freeze(clone(chosen.item)) : null, rendition: chosen.rendition ? Object.freeze(clone(chosen.rendition)) : null,
    reason: Object.freeze({ matched: Object.freeze([...chosen.matched]), fallback: Object.freeze([...chosen.fallback]), capability: chosen.rendition ? `${chosen.rendition.format}-supported` : null }),
    considered: Object.freeze(clone(considered.map(({ item, rendition, ...entry }) => ({ ...entry, rendition_id: rendition?.rendition_id || null }))))
  });
}

export function resolveCollection(collection, partId, request = {}) {
  const partValue = collection.parts?.[partId]; if (!partValue) fail(`${collection.collection_id} has no ${partId} part.`);
  const keys = request.keys || partValue.expected_keys || [...new Set((partValue.variants || []).flatMap((variant) => (variant.items || []).map((item) => item.key)))];
  return Object.freeze(keys.map((key) => Object.freeze({ key, ...resolveVariant(collection, { ...request, part: partId, key }) })));
}

export function coverage(collection, partId, options = {}) {
  const partValue = collection.parts?.[partId]; if (!partValue) fail(`${collection.collection_id} has no ${partId} part.`);
  const expected = Object.freeze([...(options.expectedKeys || partValue.expected_keys || [])]);
  const expectedSet = new Set(expected.map(String));
  const variants = (partValue.variants || []).map((variant) => {
    const presentKeys = new Set((variant.items || []).map((item) => String(item.key)));
    const missing = expected.filter((key) => !presentKeys.has(String(key)));
    const rows = new Map((variant.items || []).map((item) => [String(item.key), item]));
    const fields = variant.content_fields;
    const blank = Array.isArray(fields) && fields.length ? expected.filter((key) => {
      const item = rows.get(String(key));
      return item && fields.every((field) => String(item.values?.[field] ?? '').trim() === '');
    }) : null;
    return Object.freeze({ variant_id: variant.variant_id, expected: expectedSet.size, present: [...presentKeys].filter((key) => expectedSet.has(key)).length, missing: missing.length, missing_keys: Object.freeze(missing), blank: blank?.length ?? null, blank_keys: Object.freeze(blank || []) });
  });
  return Object.freeze({ scope: options.scope || 'intrinsic', expected: expected.length, variants: Object.freeze(variants) });
}

export function planTransaction({ transactionId, operations }) {
  if (!transactionId || !Array.isArray(operations) || !operations.length) fail('A transaction requires transactionId and operations.');
  const ids = new Set();
  const normalized = operations.map((operation) => {
    if (!operation.operation_id || ids.has(operation.operation_id)) fail('Every operation requires a unique operation_id.', { operation }); ids.add(operation.operation_id);
    if (!PLAN_STAGES.includes(operation.stage)) fail(`Unknown publication stage ${operation.stage}.`, { operationId: operation.operation_id });
    if (!operation.path) fail('Every operation requires a logical path.', { operationId: operation.operation_id });
    if (!operation.precondition || (!operation.precondition.hash && operation.precondition.absent !== true)) fail('Every operation requires a hash or absent precondition.', { operationId: operation.operation_id });
    if (!operation.postcondition?.hash) fail('Every operation requires a postcondition hash.', { operationId: operation.operation_id });
    return clone(operation);
  }).sort((left, right) => PLAN_STAGES.indexOf(left.stage) - PLAN_STAGES.indexOf(right.stage) || String(left.operation_id).localeCompare(String(right.operation_id)));
  if (normalized.at(-1).stage !== 'media.ver') fail('A publication transaction must activate media.ver last.');
  return Object.freeze({ transaction_id: transactionId, content_kit_version: KIT_VERSION, idempotent: true, operations: Object.freeze(normalized.map(Object.freeze)) });
}
