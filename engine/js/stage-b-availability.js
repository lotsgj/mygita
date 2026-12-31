export const STAGE_B_SUPPORTED_TEMPLATES = Object.freeze(['player-1', 'player-2', 'player-3', 'player-4']);
const stageBOrder = (rows) => rows.sort((a, b) => Number(a.order) - Number(b.order));
export function resolveRowsAvailability({ products, links, definitions, associations, productId, supportedTemplates = STAGE_B_SUPPORTED_TEMPLATES }) {
  const product = products.find((row) => row.product_id === productId);
  if (!product) throw Object.assign(new Error(`Unknown product ${productId}.`), { code: 'unknown_product', productId });
  const productEnabled = product.enabled === 'true';
  const books = stageBOrder(links.filter((row) => row.product_id === productId)).map((link) => {
    const bookEnabled = link.enabled === 'true';
    const experiences = stageBOrder(definitions.filter((row) => row.book_id === link.book_id)).map((row) => {
      const association = associations?.find((item) => item.product_id === productId && item.book_id === link.book_id && item.experience_id === row.experience_id);
      const enabled = associations ? (association ? association.enabled === 'true' : null) : row.enabled === 'true';
      const supported = supportedTemplates.includes(row.template_id);
      const reason = [];
      if (!productEnabled) reason.push('product_disabled');
      if (!bookEnabled) reason.push('book_disabled');
      if (enabled === null) reason.push('not_offered'); else if (!enabled) reason.push('experience_disabled');
      if (!supported) reason.push('unsupported_template');
      return { experienceId: row.experience_id, order: Number(row.order), enabled, available: productEnabled && bookEnabled && enabled === true, supported, reason };
    });
    const available = experiences.some((row) => row.available);
    const reason = [...new Set([...(!productEnabled ? ['product_disabled'] : []), ...(!bookEnabled ? ['book_disabled'] : []), ...(!available ? experiences.flatMap((row) => row.reason) : [])])];
    return { bookId: link.book_id, order: Number(link.order), enabled: bookEnabled, available, reason, experiences };
  });
  const options = books.flatMap((book) => book.experiences.filter((row) => row.available).map((row) => ({ bookId: book.bookId, experienceId: row.experienceId, supported: row.supported })));
  const pair = (prefix) => product[`${prefix}_book_id`] && product[`${prefix}_experience_id`] ? { bookId: product[`${prefix}_book_id`], experienceId: product[`${prefix}_experience_id`] } : null;
  const configured = { default: pair('default'), journey: pair('journey') };
  const find = (target) => options.find((row) => row.bookId === target?.bookId && row.experienceId === target?.experienceId);
  const preferred = options.filter((row) => row.supported); const pool = preferred.length ? preferred : options;
  const defaultMatch = find(configured.default);
  const selected = defaultMatch && (!preferred.length || defaultMatch.supported) ? defaultMatch : pool[0];
  const journey = find(configured.journey) || selected;
  const clean = (row) => row ? { bookId: row.bookId, experienceId: row.experienceId } : null;
  const available = books.some((row) => row.available);
  const reason = [...new Set([...(productEnabled ? [] : ['product_disabled']), ...(!available ? books.flatMap((book) => book.reason) : [])])];
  return { productId, order: Number(product.order), enabled: productEnabled, available, visible: available, reason, configured, resolved: { default: clean(selected), journey: clean(journey) }, books, diagnostics: [] };
}
