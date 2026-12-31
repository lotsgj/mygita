import { resolveRowsAvailability } from './stage-b-availability.js';
import { parseCollectionTable } from './player/collection-data.js';

// The caller supplies a validated, root-hashed snapshot. The same availability
// resolver is used by Content Kit and the app; no book manifest is read here.
export async function projectMediaCatalog(snapshot, { language = 'en' } = {}) {
  const config = snapshot.catalog.product_config;
  const rows = (reference) => reference ? parseCollectionTable(snapshot.files.get(reference.path), null, reference.path).rows : [];
  const products = rows(config.products), links = rows(config.product_books), definitions = rows(config.book_experiences);
  const associations = config.schema_version === 2 ? rows(config.product_book_experiences) : null;
  const names = (group, keys) => {
    const en = rows(config[group]?.en), local = rows(config[group]?.[language]);
    return (row) => {
      const match = (item) => keys.every((key) => item[key] === row[key]);
      const fallback = en.find(match) || {}, preferred = local.find(match) || {};
      const value = {};
      for (const field of ['name', 'short_name', 'description', 'kicker', 'note', 'features']) value[field] = preferred[field] || fallback[field] || '';
      value.name ||= row[keys.at(-1)];
      return value;
    };
  };
  const productNames = names('product_names', ['product_id']);
  const bookNames = names('book_names', ['book_id']);
  const experienceNames = names('experience_names', ['book_id', 'experience_id']);
  return products.sort((a, b) => Number(a.order) - Number(b.order)).map((product) => {
    const availability = resolveRowsAvailability({ products, links, definitions, associations, productId: product.product_id });
    if (!availability.visible) return null;
    const books = availability.books.filter((book) => book.available).map((book) => {
      const bookName = bookNames({ book_id: book.bookId });
      const experiences = book.experiences.filter((entry) => entry.available).map((entry) => {
        const definition = definitions.find((row) => row.book_id === book.bookId && row.experience_id === entry.experienceId);
        const label = experienceNames(definition);
        return { ...definition, ...entry, ...label, id: entry.experienceId, renderer: definition.template_id, label: label.name };
      });
      return { id: book.bookId, name: bookName.name, shortName: bookName.short_name || bookName.name, experiences };
    });
    const label = productNames(product);
    return { id: product.product_id, name: label.name, shortName: label.short_name || label.name, description: label.description, books, defaultExperience: availability.resolved.default, journeyExperience: availability.resolved.journey, languages: { source: product.source_language, defaultContent: product.default_content_language, content: String(product.content_languages || '').split(',').filter(Boolean) } };
  }).filter(Boolean);
}

// Convert Media's product/book graph into reader configuration while retaining
// generic player presentation for known templates. Book-specific cards remain
// on the graph so that a shared experience can have different details per book.
export function materializeMediaProducts(catalog, existing, { language = 'en' } = {}) {
  const allTemplates = existing.flatMap((product) => product.config?.experiences || []);
  return catalog.map((product, index) => {
    const previous = existing.find((item) => item.id === product.id);
    const inherited = previous?.config || existing.find((item) => item.config)?.config || {};
    const byId = new Map();
    for (const book of product.books) for (const item of book.experiences) {
      const old = previous?.config?.experiences?.find((entry) => entry.id === item.id)
        || allTemplates.find((entry) => entry.renderer === item.renderer) || {};
      const prior = byId.get(item.id);
      if (prior) { prior.bookIds.push(book.id); continue; }
      byId.set(item.id, { ...old, id: item.id, renderer: item.renderer, label: item.label,
        bookId: book.id, bookIds: [book.id], available: true, supported: item.supported, cardImage: item.cardImage || old.cardImage || '',
        kicker: item.kicker, note: item.note, description: item.description, features: item.features,
        kickerKey: '', noteKey: '', descriptionKey: '', featuresKey: '' });
    }
    const oldLanguages = inherited.languages || {};
    const registry = { ...(oldLanguages.registry || {}) };
    for (const code of [product.languages.source, ...product.languages.content, ...(oldLanguages.interface || ['en', 'kn'])]) if (code && !registry[code]) registry[code] = { name: code, nativeName: code };
    const languages = { ...oldLanguages, ...product.languages, interface: oldLanguages.interface || ['en', 'kn'], registry };
    return { ...previous, id: product.id, order: index + 1, books: product.books,
      metadata: { ...(previous?.metadata || {}), [language]: { name: product.name, shortName: product.shortName, description: product.description } },
      config: { ...inherited, id: product.id, name: product.name, languages,
        defaultExperience: product.defaultExperience?.experienceId || '', journeyExperience: product.journeyExperience?.experienceId || '',
        experiences: [...byId.values()] } };
  });
}
