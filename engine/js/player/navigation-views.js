// Pure navigation model: the same rules can be used by the player and Content-Kit.
export async function loadNavigationModel({ declaration, readRows, canonical, experienceSids, chapters, chapterNames }) {
  if (!declaration || typeof readRows !== 'function') throw new Error('Navigation declaration and reader are required.');
  const views = await readRows(declaration.views, 'navigation-views');
  const groups = await readRows(declaration.groups, 'navigation-groups');
  const viewNames = {}, groupNames = {}, sequences = {};
  for (const [language, path] of Object.entries(declaration.view_names || {})) viewNames[language] = await readRows(path, 'navigation-view-names');
  for (const [language, path] of Object.entries(declaration.group_names || {})) groupNames[language] = await readRows(path, 'navigation-group-names');
  for (const view of views) sequences[view.sequence] = await readRows(view.sequence, view.type === 'chapter' ? 'sequence' : 'navigation-sequence');
  return { views, groups, viewNames, groupNames, sequences, canonical, experienceSids, chapters, chapterNames };
}

export function validateNavigationModel(model) {
  const errors = [], warnings = [];
  const fail = (message) => errors.push(message);
  const views = model.views || [], groups = model.groups || [];
  const ids = new Set(), orders = new Set();
  for (const view of views) {
    if (!view.view_id || ids.has(view.view_id)) fail('Duplicate or missing view id');
    ids.add(view.view_id);
    if (!/^[1-9]\d*$/.test(String(view.order)) || orders.has(String(view.order))) fail('Invalid or duplicate view order');
    orders.add(String(view.order));
    if (!['true', 'false'].includes(String(view.enabled))) fail(`Invalid enabled value: ${view.view_id}`);
    if (!['chapter', 'grouped'].includes(view.type)) fail(`Invalid view type: ${view.view_id}`);
    if (!view.sequence || !Object.hasOwn(model.sequences || {}, view.sequence)) fail(`Missing sequence: ${view.view_id}`);
    if (!(model.viewNames?.en || []).some((row) => row.view_id === view.view_id && row.name?.trim())) fail(`Missing English view name: ${view.view_id}`);
    if (!(model.viewNames?.kn || []).some((row) => row.view_id === view.view_id && row.name?.trim())) warnings.push({ view_id: view.view_id, code: 'missing_kannada_view_name' });
  }
  if (!views.some((view) => String(view.enabled) === 'true')) fail('At least one view must be enabled');
  for (const [language, rows] of Object.entries(model.viewNames || {})) {
    const seen = new Set();
    for (const row of rows) {
      if (!ids.has(row.view_id) || seen.has(row.view_id)) fail(`Unknown or duplicate ${language} view name: ${row.view_id}`);
      seen.add(row.view_id);
    }
  }
  const canonical = new Map((model.canonical || []).map((row) => [row.sid, row]));
  const experience = new Set((model.experienceSids || model.canonical || []).map((row) => typeof row === 'string' ? row : row.sid));
  const chapterIds = new Set((model.chapters || []).map((row) => row.cid));
  for (const view of views) {
    const own = groups.filter((group) => group.view_id === view.view_id);
    const byId = new Map();
    for (const group of own) {
      if (!group.group_id || byId.has(group.group_id)) fail(`Duplicate or missing group: ${view.view_id}`);
      byId.set(group.group_id, group);
      if (group.chapter && !chapterIds.has(group.chapter)) fail(`Unknown chapter: ${group.chapter}`);
      if (!group.chapter && !(model.groupNames?.en || []).some((row) => row.view_id === view.view_id && row.group_id === group.group_id && row.name?.trim())) fail(`Missing English group name: ${group.group_id}`);
      if (!group.chapter && !(model.groupNames?.kn || []).some((row) => row.view_id === view.view_id && row.group_id === group.group_id && row.name?.trim())) warnings.push({ view_id: view.view_id, group_id: group.group_id, code: 'missing_kannada_group_name' });
    }
    for (const group of own) {
      let current = group, visited = new Set();
      while (current) {
        if (visited.has(current.group_id)) { fail(`Group cycle: ${group.group_id}`); break; }
        visited.add(current.group_id);
        if (current.parent_id && !byId.has(current.parent_id)) { fail(`Unknown parent: ${current.parent_id}`); break; }
        current = byId.get(current.parent_id);
      }
    }
    const rows = model.sequences?.[view.sequence] || [], seen = new Set(), used = new Set(), lastRun = new Map();
    if (!rows.length) fail(`Empty view sequence: ${view.view_id}`);
    if (view.type === 'chapter' && rows.map((row) => row.sid).join('\u0000') !== [...experience].join('\u0000')) fail(`Invalid chapter sequence: ${view.view_id}`);
    rows.forEach((row, index) => {
      if (Number(row.position) !== index + 1) fail(`Invalid position in ${view.view_id}`);
      if (seen.has(row.sid) || !canonical.has(row.sid) || !experience.has(row.sid)) fail(`Duplicate or unknown SID: ${row.sid}`);
      seen.add(row.sid);
      if (view.type !== 'grouped') return;
      if (!['', 'anchor', 'power'].includes(row.role || '')) fail(`Invalid role: ${row.role}`);
      let group = byId.get(row.group_id), visited = new Set();
      if (!group) { fail(`Unknown group: ${row.group_id}`); return; }
      if (own.some((candidate) => candidate.parent_id === group.group_id)) fail(`Verse assigned to non-leaf: ${group.group_id}`);
      while (group && !visited.has(group.group_id)) {
        visited.add(group.group_id); used.add(group.group_id);
        if (lastRun.has(group.group_id) && lastRun.get(group.group_id) !== index - 1) fail(`Noncontiguous group: ${group.group_id}`);
        lastRun.set(group.group_id, index);
        if (group.chapter && canonical.get(row.sid)?.cid !== group.chapter) fail(`SID does not belong to chapter: ${row.sid}`);
        group = byId.get(group.parent_id);
      }
    });
    if (view.type === 'grouped') for (const group of own) if (!used.has(group.group_id)) fail(`Empty group: ${group.group_id}`);
    const missing = [...experience].filter((sid) => !seen.has(sid));
    if (missing.length) warnings.push({ view_id: view.view_id, code: 'omitted_sids', sids: missing });
  }
  for (const group of groups) if (!ids.has(group.view_id)) fail(`Unknown group view: ${group.view_id}`);
  for (const [language, rows] of Object.entries(model.groupNames || {})) {
    const seen = new Set();
    for (const row of rows) {
      const key = JSON.stringify([row.view_id, row.group_id]);
      if (seen.has(key) || !groups.some((group) => group.view_id === row.view_id && group.group_id === row.group_id)) fail(`Unknown or duplicate ${language} group name: ${row.group_id}`);
      seen.add(key);
    }
  }
  return { errors, warnings };
}

export function readNavigationModel(model, viewId, language = 'en') {
  const view = (model.views || []).find((entry) => entry.view_id === viewId);
  if (!view) return null;
  const rows = model.sequences?.[view.sequence] || [];
  const names = (model.groupNames?.[language] || []).concat(model.groupNames?.en || []);
  const groups = new Map((model.groups || []).filter((group) => group.view_id === viewId).map((group) => {
    const name = group.chapter ? (model.chapterNames?.[language]?.[group.chapter] || model.chapterNames?.en?.[group.chapter] || group.chapter) : (names.find((row) => row.view_id === viewId && row.group_id === group.group_id)?.name || group.group_id);
    return [group.group_id, { ...group, name, children: [], sids: [] }];
  }));
  const roots = [], added = new Set();
  for (const row of rows) {
    let group = groups.get(row.group_id), chain = [], seen = new Set();
    if (group) group.sids.push(row.sid);
    while (group && !seen.has(group.group_id)) { seen.add(group.group_id); chain.unshift(group); group = groups.get(group.parent_id); }
    chain.forEach((node, index) => { if (!added.has(node.group_id)) { (index ? chain[index - 1].children : roots).push(node); added.add(node.group_id); } });
  }
  return { ...view, sids: rows.map((row) => row.sid), groups: roots };
}

export function navigationModelCoverage(model, viewId) {
  const view = readNavigationModel(model, viewId);
  const present = new Set(view?.sids || []);
  return { missing_sids: (model.experienceSids || model.canonical || []).map((row) => typeof row === 'string' ? row : row.sid).filter((sid) => !present.has(sid)) };
}

export function selectNavigationState(model, { viewId = '', sid = '', mode = 'resume' } = {}) {
  const enabled = (model.views || []).filter((view) => String(view.enabled) === 'true').sort((a, b) => Number(a.order) - Number(b.order));
  if (!enabled.length) return null;
  const contains = (view) => (model.sequences?.[view.sequence] || []).some((row) => row.sid === sid);
  let view = enabled.find((entry) => entry.view_id === viewId) || enabled[0];
  if (sid && mode !== 'switch' && !contains(view)) {
    view = enabled.find(contains);
    if (!view) return null;
  }
  const rows = model.sequences?.[view.sequence] || [];
  const selectedSid = sid && contains(view) ? sid : rows[0]?.sid;
  return selectedSid ? { viewId: view.view_id, sid: selectedSid } : null;
}

export function stepNavigationSid(model, viewId, sid, offset) {
  const view = (model.views || []).find((entry) => entry.view_id === viewId);
  const rows = model.sequences?.[view?.sequence] || [];
  const index = rows.findIndex((row) => row.sid === sid);
  return index < 0 ? null : rows[index + offset]?.sid || null;
}
