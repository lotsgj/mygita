import { validateDeckDescriptor } from '../media-contract.js';
import {
  AUDIO_CATALOG_HEADERS, AUDIO_CUE_HEADERS, AUDIO_CUE_PURPOSE_HEADERS, AUDIO_REGISTRY_HEADERS,
  CONTEMPLATION_CATALOG_HEADERS, CONTEMPLATION_COMPOSITION_HEADERS, CONTEMPLATION_MASTER_HEADERS,
  DECK_CATALOG_HEADERS, DECK_COMPOSITION_HEADERS, DECK_REGISTRY_HEADERS,
  ILLUSTRATION_CATALOG_HEADERS, ILLUSTRATION_COMPOSITION_HEADERS, ILLUSTRATION_METADATA_HEADERS,
  LOCALIZED_MASTER_HEADERS, MEDIA_COMPOSITION_HEADERS, SEQUENCE_HEADERS, SOURCE_MASTER_HEADERS, CHAPTER_SOURCE_MASTER_HEADERS, CHAPTER_LOCALIZED_MASTER_HEADERS, CHAPTER_HEADERS, CHAPTER_NAME_HEADERS,
  STRUCTURAL_VERSE_REGISTRY_HEADERS, VERSE_CATALOG_HEADERS, VERSE_LOCALIZED_REGISTRY_HEADERS,
  compositionHeaderRule, localizedRegistryFields, localizedRegistryHeaderRule, localizedRegistryHeaders
} from './collection-contracts.js';

export * from './collection-contracts.js';

export let COLLECTION_ROOT = 'data/collections';
export let EXPERIENCE_ROOT = 'data/experiences';

export function setCollectionRoot(root = 'data/collections') {
  COLLECTION_ROOT = String(root || 'data/collections').replace(/\/+$/, '');
  EXPERIENCE_ROOT = COLLECTION_ROOT.replace(/\/collections$/, '/experiences');
}

export const MASTER_HEADERS = {
  sa: SOURCE_MASTER_HEADERS,
  en: LOCALIZED_MASTER_HEADERS,
  kn: LOCALIZED_MASTER_HEADERS
};
export const IMAGE_REGISTRY_HEADERS = localizedRegistryHeaders('images');
export const TEXT_REGISTRY_HEADERS = localizedRegistryHeaders('text');
export const LOCALIZED_REGISTRY_FIELDS = Object.freeze({ images: Object.freeze(localizedRegistryFields(IMAGE_REGISTRY_HEADERS, 'images')), text: Object.freeze(localizedRegistryFields(TEXT_REGISTRY_HEADERS, 'text')) });

export function decode(value) {
  return String(value ?? '').replace(/\\n/g, '\n');
}

export function encode(value) {
  const encoded = String(value ?? '').replace(/\r\n?/g, '\n').replace(/\n/g, '\\n');
  if (encoded.includes('#')) throw new Error('The # character is not allowed in collection data.');
  return encoded;
}

export function joinChapterRegistry(masterTables, chapterTable, chapterNames) {
  const chapterIndex = new Map(); const orders = new Set();
  for (const row of chapterTable.rows) {
    if (!row.cid || chapterIndex.has(row.cid) || !/^[1-9]\d*$/.test(row.order) || orders.has(Number(row.order))) throw new Error(`Invalid chapter ID or order: ${row.cid}.`);
    chapterIndex.set(row.cid, row); orders.add(Number(row.order));
  }
  const names = {};
  for (const [language, table] of chapterNames) {
    const rows = new Map();
    for (const row of table.rows) {
      if (!chapterIndex.has(row.cid) || rows.has(row.cid) || !String(row.name || '').trim() || /[\r\n]/.test(row.name)) throw new Error(`Invalid ${language} chapter name: ${row.cid}.`);
      rows.set(row.cid, row.name);
    }
    names[language] = rows;
  }
  for (const [language, master] of Object.entries(masterTables)) {
    const seen = new Set();
    for (const row of master.rows) {
      const chapter = chapterIndex.get(row.cid);
      if (!chapter) throw new Error(`Verse ${row.sid} references unknown chapter ${row.cid}.`);
      row.chapter_name = names[language]?.get(row.cid) || names.en?.get(row.cid) || row.cid;
      row.chapter_order = Number(chapter.order);
      seen.add(row.cid);
    }
    for (const cid of chapterIndex.keys()) if (!seen.has(cid)) throw new Error(`Chapter ${cid} has no verse in ${language}.`);
  }
}

export function parseCollectionTable(text, expectedHeaders, label = 'collection data') {
  const lines = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n').filter((line) => line.length);
  if (!lines.length) throw new Error(label + ' is empty.');
  const headers = lines.shift().split('#');
  const matches = typeof expectedHeaders === 'function' ? expectedHeaders(headers) : !expectedHeaders || headers.join('#') === expectedHeaders.join('#');
  if (!matches) {
    const legacySanskritHeaders = ['cid', 'snum', 'sid', 'chapter_name', 'shloka', 'word_by_word', 'meaning', 'word_by_word_meaning'];
    if (Array.isArray(expectedHeaders) && expectedHeaders.includes('shloka_raw') && headers.join('#') === legacySanskritHeaders.join('#')) {
      throw new Error(label + ' uses the legacy Sanskrit schema. Add shloka_raw between chapter_name and shloka.');
    }
    throw new Error(label + ' header does not match its collection contract.');
  }
  const seen = new Set();
  const rows = lines.map((line, index) => {
    const fields = line.split('#');
    if (fields.length !== headers.length) throw new Error(label + ' row ' + (index + 2) + ' has an invalid field count.');
    const row = Object.fromEntries(headers.map((header, fieldIndex) => [header, decode(fields[fieldIndex])]));
    if (row.sid) {
      if (row.sid !== row.cid + '.' + row.snum && 'cid' in row) throw new Error(label + ' contains an invalid SID: ' + row.sid);
      const key = row.asset_order && row.cue_order
        ? row.sid + ':' + row.asset_order + ':' + row.cue_order
        : row.order ? row.sid + ':' + row.order : row.sid;
      if (seen.has(key)) throw new Error(label + ' contains duplicate key ' + key + '.');
      seen.add(key);
    }
    return row;
  });
  return { headers, rows };
}

async function fetchText(url, version) {
  const source = String(url || '');
  const dataPrefix = COLLECTION_ROOT.replace(/collections$/, '');
  const resolved = source.startsWith('data/') && dataPrefix !== 'data/' ? dataPrefix + source.slice(5) : source;
  const request = new URL(resolved, location.href);
  if (version) request.searchParams.set('v', version);
  const response = await fetch(request.href);
  if (!response.ok) throw new Error('Could not load ' + url + ' (HTTP ' + response.status + ').');
  return response.text();
}

async function fetchTable(url, expectedHeaders, version) {
  return parseCollectionTable(await fetchText(url, version), expectedHeaders, url);
}

function registryEntry(registry, id, label) {
  const entry = registry.rows.find((row) => row.collection_id === id);
  if (!entry) throw new Error(label + ' collection was not found: ' + id + '.');
  return entry;
}

function catalogEntry(catalog, type, label) {
  const entry = catalog.rows.find((row) => row.content_type === type);
  if (!entry) throw new Error(label + ' catalog does not define ' + type + '.');
  return entry.content_url;
}

function optionalCatalogEntry(catalog, type) {
  return catalog.rows.find((row) => row.content_type === type)?.content_url || '';
}

function languageFile(catalog, language) {
  const entry = catalog.rows.find((row) => row.language === language && row.content_type === 'master');
  if (!entry) throw new Error('Verse collection does not define master data for ' + language + '.');
  return entry.content_url;
}

function verifyIdentity(reference, candidate, label) {
  if (reference.rows.length !== candidate.rows.length) throw new Error(label + ' does not contain the canonical SID count.');
  reference.rows.forEach((row, index) => {
    const other = candidate.rows[index];
    if (!other || row.cid !== other.cid || row.snum !== other.snum || row.sid !== other.sid) {
      throw new Error(label + ' differs from the canonical SID sequence at row ' + (index + 2) + '.');
    }
  });
}

function verifyOrderedAssetIdentity(reference, candidate, label) {
  if (reference.rows.length !== candidate.rows.length) throw new Error(label + ' does not contain the canonical asset count.');
  reference.rows.forEach((row, index) => {
    const other = candidate.rows[index];
    if (!other || row.sid !== other.sid || row.order !== other.order) {
      throw new Error(label + ' differs from its catalog SID and order at row ' + (index + 2) + '.');
    }
  });
}

function mediaKey(sid, order) {
  return sid + ':' + order;
}

function remoteMediaUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

export function normalizeGoogleDeckUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let url;
  try { url = new URL(raw); } catch { throw new Error('Google deck URL is invalid.'); }
  if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com') {
    throw new Error('Only https://docs.google.com presentation URLs are supported.');
  }
  const match = url.pathname.match(/^\/presentation\/d\/(e\/)?([^/]+)(?:\/[^/]*)?/);
  if (!match) throw new Error('Google deck URL must identify a presentation.');
  url.pathname = '/presentation/d/' + (match[1] || '') + match[2] + '/embed';
  url.search = '';
  url.searchParams.set('start', 'false');
  url.searchParams.set('loop', 'false');
  url.searchParams.set('delayms', '3000');
  url.searchParams.set('rm', 'minimal');
  url.hash = '';
  return url.href;
}

export function normalizeImageUrl(value, resolveRelative = (url) => url) {
  const sourceUrl = String(value || '').trim();
  if (!sourceUrl) throw new Error('Image URL is empty.');
  if (/^https:\/\//i.test(sourceUrl)) return { sourceUrl, resolvedUrl: sourceUrl, isExternal: true };
  if (/^[a-z][a-z\d+.-]*:/i.test(sourceUrl) || sourceUrl.startsWith('//') || sourceUrl.startsWith('/')) {
    throw new Error('Image URL must be an app-relative path or an absolute HTTPS URL.');
  }
  return { sourceUrl, resolvedUrl: resolveRelative(sourceUrl), isExternal: false };
}

function selectedSourceRows(sa, sequence) {
  if (!sequence) return sa.rows;
  const bySid = new Map(sa.rows.map((row) => [row.sid, row]));
  return sequence.rows.map((entry, index) => {
    if (entry.position !== String(index + 1)) throw new Error('Experience sequence positions must start at 1 and remain contiguous.');
    const row = bySid.get(entry.sid);
    if (!row || row.cid !== entry.cid || row.snum !== entry.snum) throw new Error('Experience sequence contains an invalid identity at position ' + entry.position + '.');
    return row;
  });
}

function verifyOrderedComposition(referenceRows, composition, label, { multiple = false, sparse = false } = {}) {
  if (!multiple) return verifyIdentity({ rows: referenceRows }, composition, label);
  const referenceBySid = new Map(referenceRows.map((row, index) => [row.sid, { row, index }]));
  const groups = new Map();
  let previousReferenceIndex = -1;
  composition.rows.forEach((row) => {
    const reference = referenceBySid.get(row.sid);
    if (!reference || row.cid !== reference.row.cid || row.snum !== reference.row.snum) throw new Error(label + ' contains an invalid identity at ' + row.sid + '.');
    if (reference.index < previousReferenceIndex) throw new Error(label + ' is not in selected SID order at ' + row.sid + '.');
    previousReferenceIndex = reference.index;
    if (!groups.has(row.sid)) groups.set(row.sid, []);
    groups.get(row.sid).push(row);
  });
  if (!sparse && groups.size !== referenceRows.length) throw new Error(label + ' does not contain every selected SID.');
  referenceRows.forEach((row) => {
    const entries = groups.get(row.sid) || [];
    entries.sort((left, right) => Number(left.order) - Number(right.order));
    entries.forEach((entry, index) => {
      if (entry.cid !== row.cid || entry.snum !== row.snum || entry.order !== String(index + 1)) {
        throw new Error(label + ' has an invalid identity or order at ' + row.sid + '.');
      }
    });
  });
}

function primaryAudioSource(experience) {
  const slot = experience?.bindings?.['primary-audio'] || {};
  return {
    collectionField: slot.collectionField || 'chant_full_sa_collection',
    orderField: slot.orderField || 'chant_full_sa_order'
  };
}

function bindingCollections(experience, bindingSlotId) {
  const values = experience?.bindings?.[bindingSlotId]?.collections;
  return Array.isArray(values) ? values : [];
}

function audioCompositionHeaders(experience) {
  const binding = primaryAudioSource(experience);
  return ['cid', 'snum', 'sid', binding.collectionField, binding.orderField];
}

function positiveInteger(value) {
  return /^[1-9]\d*$/.test(String(value));
}

function nonNegativeInteger(value) {
  return /^(0|[1-9]\d*)$/.test(String(value));
}

function cueContractError(collectionId, errors) {
  return new Error('Audio cue metadata for ' + collectionId + ' is invalid: ' + errors.join(' '));
}

export function buildAudioCueIndex({ collectionId = 'audio collection', catalog, cuePurposes, cues, strict = true }) {
  const globalErrors = [];
  const purposeById = new Map();
  for (const [index, row] of cuePurposes.rows.entries()) {
    const location = 'cue-purpose row ' + (index + 2);
    if (!row.cue_id || !row.language || !row.purpose) globalErrors.push(location + ' is incomplete.');
    else if (purposeById.has(row.cue_id)) globalErrors.push(location + ' duplicates cue_id ' + row.cue_id + '.');
    else purposeById.set(row.cue_id, Object.freeze({
      cueId: row.cue_id,
      language: row.language,
      purpose: row.purpose,
      description: row.description
    }));
  }
  if (!purposeById.size) globalErrors.push('cue-purpose.csv defines no cue purposes.');
  if (globalErrors.length) {
    if (strict) throw cueContractError(collectionId, globalErrors);
    return { purposeById, cuesByAsset: new Map(), errors: globalErrors };
  }

  const assetKeys = new Set(catalog.rows.map((row) => mediaKey(row.sid, row.order)));
  const groups = new Map();
  cues.rows.forEach((row, index) => {
    const key = mediaKey(row.sid, row.asset_order);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ row, line: index + 2 });
  });

  const cuesByAsset = new Map();
  const errors = [];
  for (const [key, entries] of groups) {
    const groupErrors = [];
    if (!assetKeys.has(key)) groupErrors.push('does not reference an audio catalog asset.');
    const orders = new Set();
    const normalized = [];
    for (const { row, line } of entries) {
      if (!row.sid || !positiveInteger(row.asset_order) || !positiveInteger(row.cue_order)) {
        groupErrors.push('line ' + line + ' has an invalid identity or order.');
        continue;
      }
      if (orders.has(row.cue_order)) groupErrors.push('line ' + line + ' duplicates cue_order ' + row.cue_order + '.');
      orders.add(row.cue_order);
      const purpose = purposeById.get(row.cue_id);
      if (!purpose) groupErrors.push('line ' + line + ' references unknown cue_id ' + row.cue_id + '.');
      if (!nonNegativeInteger(row.start_ms) || !nonNegativeInteger(row.end_ms) || Number(row.start_ms) >= Number(row.end_ms)) {
        groupErrors.push('line ' + line + ' has an invalid time range.');
      }
      if (purpose && nonNegativeInteger(row.start_ms) && nonNegativeInteger(row.end_ms) && Number(row.start_ms) < Number(row.end_ms)) {
        normalized.push(Object.freeze({
          order: Number(row.cue_order),
          cueId: row.cue_id,
          language: purpose.language,
          purpose: purpose.purpose,
          description: purpose.description,
          startMs: Number(row.start_ms),
          endMs: Number(row.end_ms)
        }));
      }
    }
    normalized.sort((left, right) => left.order - right.order);
    normalized.forEach((cue, index) => {
      if (cue.order !== index + 1) groupErrors.push('cue_order must be sequential from 1.');
      const previous = normalized[index - 1];
      if (previous && cue.startMs < previous.endMs) groupErrors.push('cue ' + cue.order + ' overlaps cue ' + previous.order + '.');
    });
    if (groupErrors.length) errors.push(...groupErrors.map((message) => key + ' ' + message));
    else cuesByAsset.set(key, Object.freeze(normalized));
  }
  if (strict && errors.length) throw cueContractError(collectionId, errors);
  return { purposeById, cuesByAsset, errors };
}

export function normalizeCollectionData({ sa, en, kn, languageTables = null, sequence = null, audioComposition, imageComposition, deckComposition = null, illustrationComposition = null, contemplationComposition = null, mediaComposition = null, audioCatalogs, audioCueIndexes = new Map(), audioCueErrors = new Map(), imageCatalogs, deckCatalogs = new Map(), illustrationCatalogs = new Map(), contemplationCatalogs = new Map(), experience, resolveMediaUrl = (url) => url, resourceUrls = {} }) {
  const localizedTables = languageTables || { en, kn };
  for (const [language, table] of Object.entries(localizedTables)) verifyIdentity(sa, table, `${language} master`);
  verifyIdentity(sa, imageComposition, 'Experience image composition');
  const sourceRows = selectedSourceRows(sa, sequence);
  verifyOrderedComposition(sourceRows, audioComposition, 'Experience audio composition');
  if (deckComposition) verifyOrderedComposition(sourceRows, deckComposition, 'Experience deck composition', { multiple: true, sparse: true });
  if (illustrationComposition) verifyOrderedComposition(sourceRows, illustrationComposition, 'Experience illustration composition', { multiple: true, sparse: true });
  if (contemplationComposition) verifyOrderedComposition(sourceRows, contemplationComposition, 'Experience contemplation composition', { multiple: true, sparse: true });
  if (mediaComposition) verifyOrderedComposition(sourceRows, mediaComposition, 'Experience media composition', { multiple: true, sparse: true });
  const binding = primaryAudioSource(experience);
  const bySid = (table) => new Map(table.rows.map((row) => [row.sid, row]));
  const localizedByLanguage = Object.fromEntries(Object.entries(localizedTables).map(([language, table]) => [language, bySid(table)]));
  const audioBySid = bySid(audioComposition);
  const imageBySid = bySid(imageComposition);
  const chapterIcons = new Map();
  for (const imageRef of imageComposition.rows) {
    if ((!imageRef.chapter_icon_collection && !imageRef.chapter_icon_order) || chapterIcons.has(imageRef.cid)) continue;
    if (!imageRef.chapter_icon_collection || !imageRef.chapter_icon_order) throw new Error('Incomplete image reference at ' + imageRef.sid + '.');
    const catalog = imageCatalogs.get(imageRef.chapter_icon_collection);
    const asset = catalog?.rows.find((row) => mediaKey(row.sid, row.order) === mediaKey(imageRef.sid, imageRef.chapter_icon_order));
    if (!asset) throw new Error('Image reference does not resolve at ' + imageRef.sid + '.');
    chapterIcons.set(imageRef.cid, resolveMediaUrl(asset.image_url));
  }
  const deckRefsBySid = new Map();
  for (const row of deckComposition?.rows || []) {
    if (!deckRefsBySid.has(row.sid)) deckRefsBySid.set(row.sid, []);
    deckRefsBySid.get(row.sid).push(row);
  }
  const groupedReferences = (composition) => {
    const groups = new Map();
    for (const reference of composition?.rows || []) {
      if (!groups.has(reference.sid)) groups.set(reference.sid, []);
      groups.get(reference.sid).push(reference);
    }
    groups.forEach((references) => references.sort((left, right) => Number(left.order) - Number(right.order)));
    return groups;
  };
  const illustrationRefsBySid = groupedReferences(illustrationComposition);
  const contemplationRefsBySid = groupedReferences(contemplationComposition);
  const mediaRefsBySid = groupedReferences(mediaComposition);

  function localizedRow(bundle, sid, order, language, label) {
    const row = bundle?.localized?.[language]?.rows.find((candidate) => mediaKey(candidate.sid, candidate.order) === mediaKey(sid, order));
    if (!row) throw new Error(label + ' does not define ' + language + ' content for ' + sid + ':' + order + '.');
    return row;
  }

  function illustrationFromReference(reference, sourceSid, isFallback = false) {
    const collectionId = reference.image_collection || reference.collection;
    const assetSid = reference.sid || sourceSid;
    const assetOrder = reference.image_order || reference.order;
    if (!collectionId || !assetOrder) throw new Error('Incomplete illustration reference at ' + sourceSid + '.');
    const bundle = illustrationCatalogs.get(collectionId);
    const asset = bundle?.catalog.rows.find((candidate) => mediaKey(candidate.sid, candidate.order) === mediaKey(assetSid, assetOrder));
    if (!asset?.image_url) throw new Error('Illustration reference does not resolve at ' + sourceSid + '.');
    const enMetadata = localizedRow(bundle, assetSid, assetOrder, 'en', 'Illustration collection ' + collectionId);
    const knMetadata = localizedRow(bundle, assetSid, assetOrder, 'kn', 'Illustration collection ' + collectionId);
    let imageLocation;
    try {
      imageLocation = normalizeImageUrl(asset.image_url, resolveMediaUrl);
      if (!isFallback && imageLocation.resolvedUrl instanceof Promise) {
        imageLocation = { ...imageLocation, resolvedUrl: imageLocation.resolvedUrl.catch(() => '') };
      }
    } catch (error) {
      if (isFallback) throw error;
      imageLocation = { sourceUrl: asset.image_url, resolvedUrl: '', isExternal: false };
    }
    return {
      mediaType: 'image',
      collectionId,
      assetSid,
      assetOrder,
      sourceUrl: imageLocation.sourceUrl,
      resolvedUrl: imageLocation.resolvedUrl,
      imageUrl: imageLocation.resolvedUrl,
      isExternal: imageLocation.isExternal,
      localized: Object.freeze({
        en: Object.freeze({ altText: enMetadata.alt_text, caption: enMetadata.caption }),
        kn: Object.freeze({ altText: knMetadata.alt_text, caption: knMetadata.caption })
      }),
      authoring: {
        catalogRow: asset,
        catalog: bundle.catalog,
        catalogUrl: bundle.catalog.url || '',
        localizedRows: { en: enMetadata, kn: knMetadata },
        localizedTables: bundle.localized,
        localizedUrls: bundle.localizedUrls || {}
      },
      isFallback
    };
  }

  function contemplationFromReference(reference, sourceSid, isFallback = false) {
    const collectionId = reference.text_collection || reference.collection;
    const assetSid = reference.sid || sourceSid;
    const assetOrder = reference.text_order || reference.order;
    if (!collectionId || !assetOrder) throw new Error('Incomplete contemplation reference at ' + sourceSid + '.');
    const bundle = contemplationCatalogs.get(collectionId);
    const asset = bundle?.catalog.rows.find((candidate) => mediaKey(candidate.sid, candidate.order) === mediaKey(assetSid, assetOrder));
    if (!asset) throw new Error('Contemplation reference does not resolve at ' + sourceSid + '.');
    const enRow = localizedRow(bundle, assetSid, assetOrder, 'en', 'Contemplation collection ' + collectionId);
    const knRow = localizedRow(bundle, assetSid, assetOrder, 'kn', 'Contemplation collection ' + collectionId);
    const enText = enRow.text;
    const knText = knRow.text;
    return Object.freeze({
      collectionId,
      assetSid,
      assetOrder,
      type: asset.line_type,
      localized: Object.freeze({ en: enText, kn: knText }),
      authoring: {
        catalogRow: asset,
        catalog: bundle.catalog,
        catalogUrl: bundle.catalog.url || '',
        localizedRows: { en: enRow, kn: knRow },
        localizedTables: bundle.localized,
        localizedUrls: bundle.localizedUrls || {}
      },
      isFallback
    });
  }
  const sequenceIndexBySid = new Map(sourceRows.map((row, index) => [row.sid, index]));
  const rows = sourceRows.map((sourceRow) => {
    const localizedRows = Object.fromEntries(Object.entries(localizedByLanguage).map(([language, index]) => [language, index.get(sourceRow.sid)]));
    const audioRef = audioBySid.get(sourceRow.sid);
    const imageRef = imageBySid.get(sourceRow.sid);
    let chantFullSaUrl = '';
    let chantFullSaCues = Object.freeze([]);
    let primaryAudioCollection = '';
    let primaryAudioOrder = '';
    let primaryAudioUrl = '';
    let primaryAudioCues = Object.freeze([]);
    const collectionId = audioRef[binding.collectionField];
    const assetOrder = audioRef[binding.orderField];
    if (collectionId || assetOrder) {
      if (!collectionId || !assetOrder) throw new Error('Incomplete audio reference at ' + sourceRow.sid + '.');
      const catalog = audioCatalogs.get(collectionId);
      const asset = catalog?.rows.find((row) => mediaKey(row.sid, row.order) === mediaKey(sourceRow.sid, assetOrder));
      if (!asset) throw new Error('Audio reference does not resolve at ' + sourceRow.sid + '.');
      primaryAudioCollection = collectionId;
      primaryAudioOrder = assetOrder;
      primaryAudioUrl = resolveMediaUrl(asset.audio_url);
      primaryAudioCues = audioCueIndexes.get(collectionId)?.get(mediaKey(sourceRow.sid, assetOrder)) || primaryAudioCues;
      if (binding.collectionField === 'chant_full_sa_collection') {
        chantFullSaUrl = primaryAudioUrl;
        chantFullSaCues = primaryAudioCues;
      }
    }
    let chapterIconUrl = '';
    if (imageRef.chapter_icon_collection || imageRef.chapter_icon_order) {
      if (!imageRef.chapter_icon_collection || !imageRef.chapter_icon_order) throw new Error('Incomplete image reference at ' + sourceRow.sid + '.');
      const catalog = imageCatalogs.get(imageRef.chapter_icon_collection);
      const asset = catalog?.rows.find((row) => mediaKey(row.sid, row.order) === mediaKey(sourceRow.sid, imageRef.chapter_icon_order));
      if (!asset) throw new Error('Image reference does not resolve at ' + sourceRow.sid + '.');
      chapterIconUrl = resolveMediaUrl(asset.image_url);
    }
    const compositionRows = (deckRefsBySid.get(sourceRow.sid) || []).sort((left, right) => Number(left.order) - Number(right.order));
    const deckSlots = [];
    for (const [deckCollection, catalog] of deckCatalogs) {
      const assets = catalog.rows.filter((asset) => asset.sid === sourceRow.sid).sort((left, right) => Number(left.order) - Number(right.order));
      assets.forEach((asset, index) => {
        const compositionRow = compositionRows.find((entry) => entry.deck_collection === deckCollection && entry.deck_order === asset.order) || compositionRows[index];
        let embedUrl = '';
        if (asset.provider_url) embedUrl = normalizeGoogleDeckUrl(asset.provider_url);
        deckSlots.push({
          order: Number(compositionRow?.order || index + 1),
          collectionId: deckCollection,
          catalogOrder: asset.order,
          sourceUrl: asset.provider_url || asset.deck_url,
          descriptorUrl: asset.deck_url,
          embedUrl,
          title: asset.title,
          language: asset.language,
          compositionRow,
          compositionTable: deckComposition,
          compositionUrl: resourceUrls.decks,
          catalogRow: asset,
          catalog,
          catalogUrl: catalog.url || ''
        });
      });
    }
    deckSlots.sort((left, right) => left.order - right.order);
    const fallbackIllustration = experience?.fallbacks?.illustration
      ? illustrationFromReference(experience.fallbacks.illustration, sourceRow.sid, true)
      : null;
    const withIllustrationFallback = (illustration) => illustration.isFallback || !fallbackIllustration
      ? illustration
      : { ...illustration, fallback: fallbackIllustration };
    const illustrationReferences = (illustrationRefsBySid.get(sourceRow.sid) || []).filter((reference) => reference.image_collection || reference.image_order);
    const illustrations = illustrationReferences.map((reference) => withIllustrationFallback(illustrationFromReference(reference, sourceRow.sid)));
    if (!illustrations.length && fallbackIllustration) illustrations.push(fallbackIllustration);
    const contemplationReferences = (contemplationRefsBySid.get(sourceRow.sid) || []).filter((reference) => reference.text_collection || reference.text_order);
    const contemplationLines = contemplationReferences.map((reference) => contemplationFromReference(reference, sourceRow.sid));
    const fallbackContemplation = experience?.fallbacks?.contemplation
      ? contemplationFromReference(experience.fallbacks.contemplation, sourceRow.sid, true)
      : null;
    if (!contemplationLines.length && fallbackContemplation) contemplationLines.push(fallbackContemplation);
    const mediaItems = [];
    for (const reference of (mediaRefsBySid.get(sourceRow.sid) || []).filter((entry) => entry.media_type || entry.collection || entry.asset_order)) {
      if (!reference.media_type || !reference.collection || !reference.asset_order) throw new Error('Incomplete media reference at ' + sourceRow.sid + '.');
      if (reference.media_type === 'image' || reference.media_type === 'animated_image') {
        const item = withIllustrationFallback(illustrationFromReference({ image_collection: reference.collection, image_order: reference.asset_order, sid: sourceRow.sid }, sourceRow.sid));
        mediaItems.push({ ...item, mediaType: reference.media_type, order: Number(reference.order), compositionRow: reference });
      } else if (reference.media_type === 'google_deck') {
        const deck = deckSlots.find((item) => item.collectionId === reference.collection && item.catalogOrder === reference.asset_order);
        if (!deck?.sourceUrl) throw new Error('Google deck media reference does not resolve at ' + sourceRow.sid + '.');
        mediaItems.push({
          mediaType: 'google_deck', order: Number(reference.order), collectionId: deck.collectionId,
          assetSid: sourceRow.sid, assetOrder: deck.catalogOrder, sourceUrl: deck.sourceUrl,
          resolvedUrl: deck.embedUrl, embedUrl: deck.embedUrl, title: deck.title,
          localized: Object.freeze({ en: Object.freeze({ altText: deck.title || '', caption: '' }), kn: Object.freeze({ altText: deck.title || '', caption: '' }) }),
          isExternal: true, isFallback: false, compositionRow: reference,
          authoring: { catalogRow: deck.catalogRow, catalog: deck.catalog, catalogUrl: deck.catalogUrl }
        });
      } else if (reference.media_type === 'video') {
        mediaItems.push({ mediaType: 'video', order: Number(reference.order), collectionId: reference.collection, assetOrder: reference.asset_order, compositionRow: reference, reserved: true });
      } else throw new Error('Unsupported media type at ' + sourceRow.sid + ': ' + reference.media_type + '.');
    }
    if (!mediaItems.length && fallbackIllustration) mediaItems.push({ ...fallbackIllustration, order: 1 });
    mediaItems.sort((left, right) => left.order - right.order);
    return {
      cid: sourceRow.cid,
      snum: sourceRow.snum,
      sid: sourceRow.sid,
      source: {
        chapterName: sourceRow.chapter_name, chapterOrder: sourceRow.chapter_order,
        shlokaRaw: sourceRow.shloka_raw,
        shloka: sourceRow.shloka,
        wordByWord: sourceRow.word_by_word,
        meaning: sourceRow.meaning,
        wordByWordMeaning: sourceRow.word_by_word_meaning
      },
      languages: Object.fromEntries(Object.entries(localizedRows).map(([language, localizedRow]) => [language, {
        chapterName: localizedRow.chapter_name, transliteration: localizedRow.transliteration,
        meaning: localizedRow.meaning, wordByWordMeaning: localizedRow.word_by_word_meaning
      }])),
      media: {
        primaryAudioCollection,
        primaryAudioOrder,
        primaryAudioUrl,
        primaryAudioCues,
        chantFullSaUrl,
        chantFullSaCues,
        chapterIconUrl,
        illustrations: Object.freeze(illustrations),
        items: Object.freeze(mediaItems),
        decks: deckSlots.filter((deck) => deck.sourceUrl),
        deckSlots
      },
      contemplation: { lines: Object.freeze(contemplationLines), fallback: fallbackContemplation }
      ,authoring: {
        sequenceIndexBySid,
        deckComposition: deckComposition && { url: resourceUrls.decks, table: deckComposition },
        illustrationComposition: illustrationComposition && { url: resourceUrls.illustrations, table: illustrationComposition },
        mediaComposition: mediaComposition && { url: resourceUrls.media, table: mediaComposition },
        contemplationComposition: contemplationComposition && { url: resourceUrls.contemplations, table: contemplationComposition },
        illustrationCatalogs,
        contemplationCatalogs,
        deckCatalogs: new Map([...deckCatalogs].map(([id, table]) => [id, { url: table.url || '', table }]))
      }
    };
  });
  return {
    schemaVersion: 3,
    experience,
    rows,
    chapterIcons,
    authoring: {
      deckComposition: deckComposition && { url: resourceUrls.decks, table: deckComposition },
      illustrationComposition: illustrationComposition && { url: resourceUrls.illustrations, table: illustrationComposition },
      contemplationComposition: contemplationComposition && { url: resourceUrls.contemplations, table: contemplationComposition },
      mediaComposition: mediaComposition && { url: resourceUrls.media, table: mediaComposition },
      deckCatalogs: new Map([...deckCatalogs].map(([id, table]) => [id, { url: table.url || '', table }])),
      illustrationCatalogs,
      contemplationCatalogs
    },
    diagnostics: { audioCues: Object.fromEntries(audioCueErrors) }
  };
}

async function loadMediaCatalogs(type, composition, collectionField, headers, version, declaredIds = []) {
  const collectionIds = new Set([...declaredIds, ...composition.rows.map((row) => row[collectionField]).filter(Boolean)]);
  const registry = await fetchTable(COLLECTION_ROOT + '/' + type + '/collection.csv', null, version);
  const catalogs = new Map();
  for (const id of collectionIds) {
    const entry = registryEntry(registry, id, type);
    const catalog = await fetchTable(entry.catalog_url, headers, version);
    catalog.url = entry.catalog_url;
    catalogs.set(id, catalog);
  }
  return catalogs;
}

async function loadLocalizedCatalogs({ type, composition, collectionField, catalogHeaders, localizedHeaders, localizedFields, registryHeaders, version, declaredIds = [] }) {
  const collectionIds = new Set([...declaredIds, ...composition.rows.map((row) => row[collectionField]).filter(Boolean)]);
  const registry = await fetchTable(COLLECTION_ROOT + '/' + type + '/collection.csv', registryHeaders, version);
  const catalogs = new Map();
  for (const id of collectionIds) {
    const entry = registryEntry(registry, id, type);
    const catalog = await fetchTable(entry.catalog_url, catalogHeaders, version);
    catalog.url = entry.catalog_url;
    const localized = {};
    const fields = localizedRegistryFields(registry.headers, type);
    for (const [language, field] of Object.entries(fields)) {
      const url = entry[field];
      if (!url) throw new Error(type + ' collection ' + id + ' does not define ' + language + ' content.');
      localized[language] = await fetchTable(url, localizedHeaders, version);
      verifyOrderedAssetIdentity(catalog, localized[language], type + ' collection ' + id + ' ' + language);
    }
    catalogs.set(id, { catalog, localized, localizedUrls: Object.fromEntries(Object.entries(fields).map(([language, field]) => [language, entry[field]])) });
  }
  return catalogs;
}

async function loadAudioCatalogs(composition, collectionField, version) {
  const collectionIds = new Set(composition.rows.map((row) => row[collectionField]).filter(Boolean));
  const registry = await fetchTable(COLLECTION_ROOT + '/audio/collection.csv', AUDIO_REGISTRY_HEADERS, version);
  const catalogs = new Map();
  const cueIndexes = new Map();
  const cueErrors = new Map();
  for (const id of collectionIds) {
    const entry = registryEntry(registry, id, 'audio');
    const catalog = await fetchTable(entry.catalog_url, AUDIO_CATALOG_HEADERS, version);
    catalogs.set(id, catalog);
    if (!entry.cue_purpose_url && !entry.cue_url) continue;
    if (!entry.cue_purpose_url || !entry.cue_url) {
      cueErrors.set(id, ['Audio collection must define both cue_purpose_url and cue_url.']);
      continue;
    }
    try {
      const [cuePurposes, cues] = await Promise.all([
        fetchTable(entry.cue_purpose_url, AUDIO_CUE_PURPOSE_HEADERS, version),
        fetchTable(entry.cue_url, AUDIO_CUE_HEADERS, version)
      ]);
      const result = buildAudioCueIndex({ collectionId: id, catalog, cuePurposes, cues, strict: false });
      cueIndexes.set(id, result.cuesByAsset);
      if (result.errors.length) cueErrors.set(id, result.errors);
    } catch (error) {
      cueErrors.set(id, [error.message]);
    }
  }
  return { catalogs, cueIndexes, cueErrors };
}

function configuredVerseCollections(experience) {
  const ids = experience.verseCollections?.length ? experience.verseCollections : [experience.verseCollection];
  return [...new Set(ids.filter(Boolean))];
}

function localizedCollectionRows(structural, localizedTables) {
  return structural.rows.filter((row) => row.enabled !== 'false').map((row) => {
    const localized = {};
    for (const [language, table] of Object.entries(localizedTables)) {
      const value = table.rows.find((candidate) => candidate.collection_id === row.collection_id) || {};
      localized[language] = { name: value.name || '', shortName: value.short_name || '', description: value.description || '' };
    }
    return { id: row.collection_id, order: Number(row.order || 0), localized };
  }).sort((left, right) => left.order - right.order);
}

export async function loadCollectionExperience(experienceId, { version = '', collectionId = '' } = {}) {
  const resolveMediaUrl = (value) => {
    const remote = remoteMediaUrl(value);
    if (remote) return remote;
    const source = String(value || '');
    const dataPrefix = COLLECTION_ROOT.replace(/collections$/, '');
    const resolved = source.startsWith('data/') && dataPrefix !== 'data/' ? dataPrefix + source.slice(5) : source;
    return new URL(resolved, location.href).href;
  };
  const experienceRegistry = await fetchTable(EXPERIENCE_ROOT + '/collection.csv', null, version);
  const experienceEntry = registryEntry(experienceRegistry, experienceId, 'Experience');
  const experienceCatalog = await fetchTable(experienceEntry.catalog_url, ['content_type', 'content_url'], version);
  const configurationUrl = catalogEntry(experienceCatalog, 'configuration', experienceId);
  const configurationResponse = await fetchText(configurationUrl, version);
  const experience = JSON.parse(configurationResponse);
  if (experience.id !== experienceId || experience.schemaVersion !== 1) throw new Error('Unsupported experience configuration for ' + experienceId + '.');

  const verseRegistry = await fetchTable(COLLECTION_ROOT + '/verses/collection.csv', STRUCTURAL_VERSE_REGISTRY_HEADERS, version);
  const configured = configuredVerseCollections(experience);
  const activeCollection = configured.includes(collectionId) ? collectionId : configured[0];
  const verseEntry = registryEntry(verseRegistry, activeCollection, 'Verse');
  const localizedTables = Object.fromEntries(await Promise.all(['sa', 'en', 'kn'].map(async (language) => [language, await fetchTable(`${COLLECTION_ROOT}/verses/collection_${language}.csv`, VERSE_LOCALIZED_REGISTRY_HEADERS, version)])));
  const collections = localizedCollectionRows({ ...verseRegistry, rows: verseRegistry.rows.filter((row) => configured.includes(row.collection_id)) }, localizedTables);
  const verseCatalog = await fetchTable(verseEntry.catalog_url, VERSE_CATALOG_HEADERS, version);
  const sequenceUrl = optionalCatalogEntry(experienceCatalog, 'sequence');
  const deckCompositionUrl = optionalCatalogEntry(experienceCatalog, 'decks');
  const illustrationCompositionUrl = optionalCatalogEntry(experienceCatalog, 'illustrations');
  const contemplationCompositionUrl = optionalCatalogEntry(experienceCatalog, 'contemplations');
  const mediaCompositionUrl = optionalCatalogEntry(experienceCatalog, 'media');
  const collectionResources = experience.collectionResources?.[activeCollection] || {};
  const audioCompositionUrl = collectionResources.audio || optionalCatalogEntry(experienceCatalog, 'audio');
  const imageCompositionUrl = collectionResources.images || optionalCatalogEntry(experienceCatalog, 'images');
  const [sa, en, kn, sequence, audioComposition, imageComposition, deckComposition, illustrationComposition, contemplationComposition, mediaComposition] = await Promise.all([
    fetchTable(languageFile(verseCatalog, 'sa'), MASTER_HEADERS.sa, version),
    fetchTable(languageFile(verseCatalog, 'en'), MASTER_HEADERS.en, version),
    fetchTable(languageFile(verseCatalog, 'kn'), MASTER_HEADERS.kn, version),
    sequenceUrl ? fetchTable(sequenceUrl, SEQUENCE_HEADERS, version) : null,
    fetchTable(audioCompositionUrl, audioCompositionHeaders(experience), version),
    fetchTable(imageCompositionUrl, ['cid', 'snum', 'sid', 'chapter_icon_collection', 'chapter_icon_order'], version),
    deckCompositionUrl ? fetchTable(deckCompositionUrl, DECK_COMPOSITION_HEADERS, version) : null,
    illustrationCompositionUrl ? fetchTable(illustrationCompositionUrl, ILLUSTRATION_COMPOSITION_HEADERS, version) : null,
    contemplationCompositionUrl ? fetchTable(contemplationCompositionUrl, CONTEMPLATION_COMPOSITION_HEADERS, version) : null,
    mediaCompositionUrl ? fetchTable(mediaCompositionUrl, MEDIA_COMPOSITION_HEADERS, version) : null
  ]);
  const [audioCollections, imageCatalogs, deckCatalogs, illustrationCatalogs, contemplationCatalogs] = await Promise.all([
    loadAudioCatalogs(audioComposition, primaryAudioSource(experience).collectionField, version),
    loadMediaCatalogs('images', imageComposition, 'chapter_icon_collection', ['sid', 'order', 'image_url'], version),
    deckComposition ? loadMediaCatalogs('deck', deckComposition, 'deck_collection', DECK_CATALOG_HEADERS, version, bindingCollections(experience, 'deck')) : new Map(),
    illustrationComposition ? loadLocalizedCatalogs({
      type: 'images', composition: illustrationComposition, collectionField: 'image_collection',
      catalogHeaders: ILLUSTRATION_CATALOG_HEADERS, localizedHeaders: ILLUSTRATION_METADATA_HEADERS,
      localizedFields: LOCALIZED_REGISTRY_FIELDS.images, registryHeaders: localizedRegistryHeaderRule('images'),
      version, declaredIds: bindingCollections(experience, 'illustration')
    }) : new Map(),
    contemplationComposition ? loadLocalizedCatalogs({
      type: 'text', composition: contemplationComposition, collectionField: 'text_collection',
      catalogHeaders: CONTEMPLATION_CATALOG_HEADERS, localizedHeaders: CONTEMPLATION_MASTER_HEADERS,
      localizedFields: LOCALIZED_REGISTRY_FIELDS.text, registryHeaders: localizedRegistryHeaderRule('text'),
      version, declaredIds: bindingCollections(experience, 'contemplation')
    }) : new Map()
  ]);
  const dataset = normalizeCollectionData({
    sa, en, kn, sequence, audioComposition, imageComposition, deckComposition, illustrationComposition, contemplationComposition, mediaComposition,
    audioCatalogs: audioCollections.catalogs,
    audioCueIndexes: audioCollections.cueIndexes,
    audioCueErrors: audioCollections.cueErrors,
    imageCatalogs, deckCatalogs, illustrationCatalogs, contemplationCatalogs, experience, resolveMediaUrl,
    resourceUrls: { sequence: sequenceUrl, audio: audioCompositionUrl, images: imageCompositionUrl, decks: deckCompositionUrl, illustrations: illustrationCompositionUrl, contemplations: contemplationCompositionUrl, media: mediaCompositionUrl }
  });
  dataset.collectionId = activeCollection;
  dataset.collections = collections;
  return dataset;
}

function selectedCollectionFiles(fileList) {
  const files = new Map();
  for (const file of Array.from(fileList || [])) {
    const original = String(file.webkitRelativePath || file.name).replace(/\\/g, '/');
    const collectionsMarker = original.indexOf('collections/');
    const experiencesMarker = original.indexOf('experiences/');
    if (collectionsMarker >= 0) files.set(COLLECTION_ROOT + '/' + original.slice(collectionsMarker + 'collections/'.length), file);
    else if (experiencesMarker >= 0) files.set(EXPERIENCE_ROOT + '/' + original.slice(experiencesMarker + 'experiences/'.length), file);
  }
  return files;
}

export async function readCollectionTextFromFiles(fileList, url) {
  const file = selectedCollectionFiles(fileList).get(url);
  if (!file) throw new Error('The selected product folder is missing ' + url + '.');
  return file.text();
}

export async function loadCollectionExperienceWithReader(experienceId, { text, resolveMediaUrl, onLanguageFile = () => {}, collectionId = '', manifest = null, tableCache = new Map(), onCoreReady = null, mediaConfiguration = null }) {
  const table = async (url, headers = null) => {
    const headerKey = Array.isArray(headers) ? headers.join('#') : headers ? String(headers) : '';
    const key = `${url}\n${headerKey}`;
    if (!tableCache.has(key)) {
      const pending = Promise.resolve(text(url))
        .then((value) => parseCollectionTable(value, headers, url))
        .catch((error) => { tableCache.delete(key); throw error; });
      tableCache.set(key, pending);
    }
    return tableCache.get(key);
  };
  let experience, experienceCatalog;
  if (mediaConfiguration) {
    experience = mediaConfiguration;
    experienceCatalog = { rows: Object.entries(experience.resources || {}).map(([content_type, content_url]) => ({ content_type, content_url })) };
  } else {
    const experienceRegistry = await table(EXPERIENCE_ROOT + '/collection.csv');
    const experienceEntry = registryEntry(experienceRegistry, experienceId, 'Experience');
    experienceCatalog = await table(experienceEntry.catalog_url, ['content_type', 'content_url']);
    experience = JSON.parse(await text(catalogEntry(experienceCatalog, 'configuration', experienceId)));
  }
  if (experience.id !== experienceId || experience.schemaVersion !== 1) throw new Error('Unsupported experience configuration for ' + experienceId + '.');
  const registryPath = (type, language = '') => {
    if (!manifest) return `${COLLECTION_ROOT}/${type}/collection${language ? `_${language}` : ''}.csv`;
    if (type === 'verses') return language ? manifest.registries?.verses?.localized?.[language] : manifest.registries?.verses?.structural;
    return manifest.registries?.[type];
  };
  const verseRegistry = await table(registryPath('verses'), STRUCTURAL_VERSE_REGISTRY_HEADERS);
  const configured = configuredVerseCollections(experience);
  const activeCollection = configured.includes(collectionId) ? collectionId : configured[0];
  const verseEntry = registryEntry(verseRegistry, activeCollection, 'Verse');
  const sourceLanguage = String(experience.sourceLanguage || 'sa');
  const declaredLanguages = [...new Set((manifest ? Object.keys(manifest.verses?.masters || {}) : (experience.languages || ['sa', 'en', 'kn'])).filter(Boolean))];
  const localizedTables = Object.fromEntries(await Promise.all(declaredLanguages.map(async (language) => [language, await table(registryPath('verses', language), VERSE_LOCALIZED_REGISTRY_HEADERS)])));
  const collections = localizedCollectionRows({ ...verseRegistry, rows: verseRegistry.rows.filter((row) => configured.includes(row.collection_id)) }, localizedTables);
  const verseCatalog = await table(verseEntry.catalog_url, VERSE_CATALOG_HEADERS);
  const catalogLanguages = [...new Set(verseCatalog.rows.map((row) => row.language).filter(Boolean))];
  const languages = catalogLanguages.length ? catalogLanguages : declaredLanguages;
  const languageUrls = Object.fromEntries(languages.map((language) => [language, languageFile(verseCatalog, language)]));
  Object.entries(languageUrls).forEach(([language, url]) => onLanguageFile(language, url));
  const sequenceUrl = optionalCatalogEntry(experienceCatalog, 'sequence');
  const deckCompositionUrl = optionalCatalogEntry(experienceCatalog, 'decks');
  const illustrationCompositionUrl = optionalCatalogEntry(experienceCatalog, 'illustrations');
  const contemplationCompositionUrl = optionalCatalogEntry(experienceCatalog, 'contemplations');
  const mediaCompositionUrl = optionalCatalogEntry(experienceCatalog, 'media');
  const collectionResources = experience.collectionResources?.[activeCollection] || {};
  const audioCompositionUrl = collectionResources.audio || optionalCatalogEntry(experienceCatalog, 'audio');
  const imageCompositionUrl = collectionResources.images || optionalCatalogEntry(experienceCatalog, 'images');
  const chapterDeclaration = manifest?.chapters;
  const mastersAndSequence = Promise.all([
    Promise.all(languages.map(async (language) => [language, await table(languageUrls[language], language === sourceLanguage ? (chapterDeclaration ? CHAPTER_SOURCE_MASTER_HEADERS : MASTER_HEADERS.sa) : (chapterDeclaration ? CHAPTER_LOCALIZED_MASTER_HEADERS : LOCALIZED_MASTER_HEADERS))])),
    sequenceUrl ? table(sequenceUrl, SEQUENCE_HEADERS) : null,
    chapterDeclaration ? table(chapterDeclaration.structural, CHAPTER_HEADERS) : null,
    chapterDeclaration ? Promise.all(Object.entries(chapterDeclaration.localized || {}).map(async ([language, path]) => [language, await table(path, CHAPTER_NAME_HEADERS)])) : []
  ]);
  const optionalCompositions = Promise.all([
    audioCompositionUrl ? table(audioCompositionUrl, audioCompositionHeaders(experience)) : null,
    imageCompositionUrl ? table(imageCompositionUrl, ['cid', 'snum', 'sid', 'chapter_icon_collection', 'chapter_icon_order']) : null,
    deckCompositionUrl ? table(deckCompositionUrl, DECK_COMPOSITION_HEADERS) : null,
    illustrationCompositionUrl ? table(illustrationCompositionUrl, ILLUSTRATION_COMPOSITION_HEADERS) : null,
    contemplationCompositionUrl ? table(contemplationCompositionUrl, CONTEMPLATION_COMPOSITION_HEADERS) : null,
    mediaCompositionUrl ? table(mediaCompositionUrl, MEDIA_COMPOSITION_HEADERS) : null
  ]);
  // Optional requests start alongside the core; observe early failures immediately.
  // The original promise is still awaited below, so callers retain its error.
  optionalCompositions.catch(() => {});
  const [masters, sequence, chapterTable, chapterNames] = await mastersAndSequence;
  const masterTables = Object.fromEntries(masters);
  const sa = masterTables[sourceLanguage];
  if (!sa) throw new Error(`Experience ${experienceId} does not define its source language ${sourceLanguage}.`);
  const languageTables = Object.fromEntries(Object.entries(masterTables).filter(([language]) => language !== sourceLanguage));
  if (chapterTable) {
    joinChapterRegistry(masterTables, chapterTable, chapterNames);
  }
  const supportsTextFirst = Boolean(experience.bindings?.['primary-verse']) || (!deckCompositionUrl && !illustrationCompositionUrl && !contemplationCompositionUrl && !mediaCompositionUrl);
  if (supportsTextFirst && typeof onCoreReady === 'function') {
    const aligned = (headers, rows = sa.rows) => ({
      headers,
      rows: rows.map((row) => Object.fromEntries(headers.map((header) => [header, ['cid', 'snum', 'sid'].includes(header) ? row[header] : ''])))
    });
    const coreDataset = normalizeCollectionData({
      sa,
      languageTables,
      sequence,
      audioComposition: aligned(audioCompositionHeaders(experience), selectedSourceRows(sa, sequence)),
      imageComposition: aligned(['cid', 'snum', 'sid', 'chapter_icon_collection', 'chapter_icon_order']),
      audioCatalogs: new Map(),
      imageCatalogs: new Map(),
      experience: { ...experience, fallbacks: {} },
      resolveMediaUrl,
      resourceUrls: { sequence: sequenceUrl, audio: audioCompositionUrl, images: imageCompositionUrl }
    });
    coreDataset.collectionId = activeCollection;
    coreDataset.collections = collections;
    coreDataset.hydrating = true;
    await onCoreReady(coreDataset);
  }
  const [audioInput, imageInput, deckComposition, illustrationComposition, contemplationComposition, mediaComposition] = await optionalCompositions;
  const emptyComposition = (headers) => ({ headers, rows: selectedSourceRows(sa, sequence).map((row) => Object.fromEntries(headers.map((header) => [header, ['cid', 'snum', 'sid'].includes(header) ? row[header] : '']))) });
  const audioComposition = audioInput || emptyComposition(audioCompositionHeaders(experience));
  const imageComposition = imageInput || emptyComposition(['cid', 'snum', 'sid', 'chapter_icon_collection', 'chapter_icon_order']);
  async function localCatalogs(type, composition, collectionField, headers, declaredIds = []) {
    const registry = await table(registryPath(type));
    const catalogs = new Map();
    for (const id of new Set([...declaredIds, ...composition.rows.map((row) => row[collectionField]).filter(Boolean)])) {
      const entry = registryEntry(registry, id, type);
      const catalog = await table(entry.catalog_url, headers);
      catalog.url = entry.catalog_url;
      if (type === 'deck') {
        for (const asset of catalog.rows) {
          const descriptor = validateDeckDescriptor(JSON.parse(await text(asset.deck_url)));
          asset.provider_url = descriptor.source;
          asset.deck_descriptor = descriptor;
        }
      }
      catalogs.set(id, catalog);
    }
    return catalogs;
  }
  async function localAudioCatalogs() {
    const registry = await table(registryPath('audio'), AUDIO_REGISTRY_HEADERS);
    const catalogs = new Map();
    const cueIndexes = new Map();
    const cueErrors = new Map();
    const binding = primaryAudioSource(experience);
    for (const id of new Set(audioComposition.rows.map((row) => row[binding.collectionField]).filter(Boolean))) {
      const entry = registryEntry(registry, id, 'audio');
      const catalog = await table(entry.catalog_url, AUDIO_CATALOG_HEADERS);
      catalogs.set(id, catalog);
      if (!entry.cue_purpose_url && !entry.cue_url) continue;
      if (!entry.cue_purpose_url || !entry.cue_url) {
        cueErrors.set(id, ['Audio collection must define both cue_purpose_url and cue_url.']);
        continue;
      }
      try {
        const [cuePurposes, cues] = await Promise.all([
          table(entry.cue_purpose_url, AUDIO_CUE_PURPOSE_HEADERS),
          table(entry.cue_url, AUDIO_CUE_HEADERS)
        ]);
        const result = buildAudioCueIndex({ collectionId: id, catalog, cuePurposes, cues, strict: false });
        cueIndexes.set(id, result.cuesByAsset);
        if (result.errors.length) cueErrors.set(id, result.errors);
      } catch (error) {
        cueErrors.set(id, [error.message]);
      }
    }
    return { catalogs, cueIndexes, cueErrors };
  }
  async function localLocalizedCatalogs({ type, composition, collectionField, catalogHeaders, localizedHeaders, localizedFields, registryHeaders, declaredIds = [] }) {
    const registry = await table(registryPath(type), registryHeaders);
    const catalogs = new Map();
    for (const id of new Set([...declaredIds, ...composition.rows.map((row) => row[collectionField]).filter(Boolean)])) {
      const entry = registryEntry(registry, id, type);
      const catalog = await table(entry.catalog_url, catalogHeaders);
      catalog.url = entry.catalog_url;
      const localized = {};
      const fields = localizedRegistryFields(registry.headers, type);
      for (const [language, field] of Object.entries(fields)) {
        const url = entry[field];
        if (!url) throw new Error(type + ' collection ' + id + ' does not define ' + language + ' content.');
        localized[language] = await table(url, localizedHeaders);
        verifyOrderedAssetIdentity(catalog, localized[language], type + ' collection ' + id + ' ' + language);
      }
      catalogs.set(id, { catalog, localized, localizedUrls: Object.fromEntries(Object.entries(fields).map(([language, field]) => [language, entry[field]])) });
    }
    return catalogs;
  }
  const [audioCollections, imageCatalogs, deckCatalogs, illustrationCatalogs, contemplationCatalogs] = await Promise.all([
    audioCompositionUrl ? localAudioCatalogs() : { catalogs: new Map(), cueIndexes: new Map(), cueErrors: new Map() },
    imageCompositionUrl ? localCatalogs('images', imageComposition, 'chapter_icon_collection', ['sid', 'order', 'image_url']) : new Map(),
    deckComposition ? localCatalogs('deck', deckComposition, 'deck_collection', DECK_CATALOG_HEADERS, bindingCollections(experience, 'deck')) : new Map(),
    illustrationComposition ? localLocalizedCatalogs({
      type: 'images', composition: illustrationComposition, collectionField: 'image_collection',
      catalogHeaders: ILLUSTRATION_CATALOG_HEADERS, localizedHeaders: ILLUSTRATION_METADATA_HEADERS,
      localizedFields: LOCALIZED_REGISTRY_FIELDS.images, registryHeaders: localizedRegistryHeaderRule('images'),
      declaredIds: bindingCollections(experience, 'illustration')
    }) : new Map(),
    contemplationComposition ? localLocalizedCatalogs({
      type: 'text', composition: contemplationComposition, collectionField: 'text_collection',
      catalogHeaders: CONTEMPLATION_CATALOG_HEADERS, localizedHeaders: CONTEMPLATION_MASTER_HEADERS,
      localizedFields: LOCALIZED_REGISTRY_FIELDS.text, registryHeaders: localizedRegistryHeaderRule('text'),
      declaredIds: bindingCollections(experience, 'contemplation')
    }) : new Map()
  ]);
  const dataset = normalizeCollectionData({
    sa, languageTables, sequence, audioComposition, imageComposition, deckComposition, illustrationComposition, contemplationComposition, mediaComposition,
    audioCatalogs: audioCollections.catalogs,
    audioCueIndexes: audioCollections.cueIndexes,
    audioCueErrors: audioCollections.cueErrors,
    imageCatalogs, deckCatalogs, illustrationCatalogs, contemplationCatalogs, experience, resolveMediaUrl,
    resourceUrls: { sequence: sequenceUrl, audio: audioCompositionUrl, images: imageCompositionUrl, decks: deckCompositionUrl, illustrations: illustrationCompositionUrl, contemplations: contemplationCompositionUrl, media: mediaCompositionUrl }
  });
  dataset.collectionId = activeCollection;
  dataset.collections = collections;
  return dataset;
}

export async function loadCollectionExperienceFromFiles(experienceId, fileList, { collectionId = '' } = {}) {
  const files = selectedCollectionFiles(fileList);
  if (!files.size) throw new Error('Choose the data/collections folder.');
  const text = async (url) => {
    const file = files.get(url);
    if (!file) throw new Error('The selected folder is missing ' + url + '.');
    return file.text();
  };
  const objectUrls = new Map();
  const resolveMediaUrl = (url) => {
    const remote = remoteMediaUrl(url);
    if (remote) return remote;
    const file = files.get(url);
    if (!file) throw new Error('The selected folder is missing media file ' + url + '.');
    if (!objectUrls.has(url)) objectUrls.set(url, URL.createObjectURL(file));
    return objectUrls.get(url);
  };
  try {
    const dataset = await loadCollectionExperienceWithReader(experienceId, { text, resolveMediaUrl, collectionId });
    dataset.release = () => {
      objectUrls.forEach((url) => URL.revokeObjectURL(url));
      objectUrls.clear();
    };
    return dataset;
  } catch (error) {
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    throw error;
  }
}

function relativeDataPath(url) {
  const prefix = 'data/';
  if (!String(url).startsWith(prefix)) throw new Error('Content path is outside data: ' + url + '.');
  return String(url).slice(prefix.length);
}

async function fileHandleAt(rootHandle, url) {
  const parts = relativeDataPath(url).split('/').filter(Boolean);
  const filename = parts.pop();
  let directory = rootHandle;
  for (const part of parts) directory = await directory.getDirectoryHandle(part);
  return directory.getFileHandle(filename);
}

export async function readCollectionTextFromDirectory(rootHandle, url) {
  return (await (await fileHandleAt(rootHandle, url)).getFile()).text();
}
