// Stage A compatibility is only for opening locations, never attributing history.
const GITA_EXPERIENCES = new Set(['gita-700', 'gita-yoga', 'gita-sara', 'gita-chant']);

export function legacyExperienceLocation(experience) {
  if (GITA_EXPERIENCES.has(experience)) return { product: 'bhagavad-gita', book: 'bhagavad-gita' };
  if (experience === 'sukta-chant') return { product: 'sukta', book: null };
  return null;
}

function parsedTime(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : -Infinity;
}

// Positive means B wins, including equal and missing timestamps.
export function compareResumeTimes(a, b) {
  return parsedTime(b) >= parsedTime(a) ? 1 : -1;
}

export function chooseContinue(record) {
  const a = record?.lastExperience || (record?.view === 'experience' ? record : null);
  const b = record?.s25b?.last;
  if (!a && !b) return null;
  if (b && (!a || compareResumeTimes(a.savedAt, b.savedAt) > 0)) return { ...b, source: 'b' };
  const mapped = legacyExperienceLocation(a.experience);
  const product = mapped?.product;
  const perExperience = (product && record?.products?.[product]?.experiences?.[a.experience]) || record?.experiences?.[a.experience];
  const root = record?.view === 'experience' && record.experience === a.experience ? record : null;
  const sid = perExperience?.sid || root?.sid || a.sid;
  return { ...a, sid, ...(mapped || { product: null, book: null }), source: 'a' };
}

export function nextResumeTimestamp(now, legacySavedAt) {
  const current = parsedTime(now);
  const legacy = parsedTime(legacySavedAt);
  const timestamp = Math.max(Number.isFinite(current) ? current : Date.now(), Number.isFinite(legacy) ? legacy + 1 : -Infinity);
  return new Date(timestamp).toISOString();
}

const encodeStageBKey = (value) => encodeURIComponent(String(value));
export function engagementPrefix(pid) {
  const typed = `${typeof pid === 'number' ? 'n' : 's'}~${encodeStageBKey(pid)}`;
  return `s25b:eng:${typed}:`;
}
export function engagementKey(pid, product, book, experience, sid) {
  return engagementPrefix(pid) + [product, book, experience, sid].map(encodeStageBKey).join(':');
}
export function historyRowIsOrphan(row, profile) {
  if (!profile) return true;
  return Boolean(row?.profileCreatedAt && profile.createdAt && row.profileCreatedAt !== profile.createdAt);
}

export function chooseLastView(record) {
  const a = record?.view;
  const b = record?.s25b?.lastView;
  if (b && (!a || compareResumeTimes(record.savedAt, b.savedAt) > 0)) return b.value;
  return a || 'home';
}

export function compareHistoryRows(left, right) {
  const a = parsedTime(left.lastMeaningfulAt); const b = parsedTime(right.lastMeaningfulAt);
  if (a !== b) return a > b ? -1 : 1;
  return String(left.sid || '').localeCompare(String(right.sid || '')) || String(left.key || '').localeCompare(String(right.key || ''));
}

export function chooseExperiencePosition(record, product, book, experience) {
  if (!record || !experience) return null;
  const b = book && product ? record.s25b?.positions?.[product]?.[book]?.[experience] : null;
  const root = record.view === 'experience' && record.experience === experience && record.sid ? record : null;
  const mapped = legacyExperienceLocation(experience);
  const legacyMatches = mapped && (product === mapped.product || (product === 'gitaverse' && mapped.product === 'bhagavad-gita')) && (!book || mapped.book === book);
  const a = legacyMatches ? (record.products?.[product]?.experiences?.[experience] || record.experiences?.[experience] || root) : null;
  if (experience === 'sukta-chant') return b ? { product, book, experience, ...b } : null;
  if (b && (!a || compareResumeTimes(a.savedAt, b.savedAt) > 0)) return { product, book, experience, ...b };
  return a?.sid ? { product: product || a.product, experience, sid: a.sid, language: a.language, savedAt: a.savedAt } : null;
}
