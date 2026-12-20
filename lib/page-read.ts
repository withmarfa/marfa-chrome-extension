import type { ArticleRead, PageMetadata, PageValues } from './page-values';
import { NO_SELECTION, type Selection, type Unselected } from './selection';
import type { ValueId, Values } from './sources';

/** The scripts WXT builds from `entrypoints/page-metadata.ts`, `page-selection.ts` and `page-article.ts`. */
export const METADATA_SCRIPT = '/page-metadata.js';
export const SELECTION_SCRIPT = '/page-selection.js';
export const ARTICLE_SCRIPT = '/page-article.js';
export type PageScript = typeof METADATA_SCRIPT | typeof SELECTION_SCRIPT | typeof ARTICLE_SCRIPT;

/** How long Defuddle may take before the save goes on with the page's metadata alone. */
const ARTICLE_MS = 5_000;

/** Chrome lets no extension script into its Web Store, whatever the extension's access. */
const STORE = /^https:\/\/(chromewebstore\.google\.com\/|chrome\.google\.com\/webstore(\/|$))/;

/**
 * Whether the extension can read a page at `address`: an `http` or `https` page that isn't the Chrome Web Store
 * or a PDF, which Chrome's viewer shows at the file's own address and no script can enter. Chrome's own pages,
 * other extensions, `view-source:` and files can't be read either.
 */
export function canReadPage(address: string | undefined): boolean {
  if (address === undefined || !URL.canParse(address)) return false;
  const { protocol, pathname } = new URL(address);
  return (
    (protocol === 'http:' || protocol === 'https:') &&
    !STORE.test(address) &&
    !/\.pdf$/i.test(pathname)
  );
}

export type PageRead = { readable: true; page: PageValues } | { readable: false };

export interface ReadDeps {
  /** Runs one of the page scripts in the tab's top frame and answers what it returned. */
  execute: (tabId: number, file: PageScript) => Promise<unknown>;
  articleMs?: number;
  /** `false` reads the page without its article, as a highlight on a saved page needs. */
  article?: boolean;
  /** `false` reads the page without the selection, as finding the page a content script is in needs. */
  selection?: boolean;
}

/** The parts of a page to leave unread. */
export type ReadParts = Pick<ReadDeps, 'article' | 'selection'>;

const TEXT_KEYS = [
  'canonical',
  'title',
  'description',
  'author',
  'published',
  'image',
  'language',
  'siteName',
  'favicon',
] as const;

function isMetadata(value: unknown): value is PageMetadata {
  if (value === null || typeof value !== 'object') return false;
  const read = value as Record<string, unknown>;
  return (
    typeof read.address === 'string' &&
    TEXT_KEYS.every((key) => read[key] === null || typeof read[key] === 'string')
  );
}

function asArticle(value: unknown): ArticleRead {
  const read = (value ?? {}) as { article?: unknown; reason?: unknown };
  const article = (read.article ?? {}) as { markdown?: unknown; wordCount?: unknown };
  if (typeof article.markdown === 'string' && typeof article.wordCount === 'number') {
    return { article: { markdown: article.markdown, wordCount: article.wordCount } };
  }
  const reasons = ['too-large', 'empty', 'timed-out'] as const;
  const reason = reasons.find((each) => each === read.reason) ?? 'failed';
  return { article: null, reason };
}

const UNSELECTED: readonly Unselected[] = [
  'none',
  'blank',
  'field',
  'editable',
  'frame',
  'too-long',
];

function isPosition(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** The selection script's answer, or none when it answered something else. */
export function asSelection(value: unknown): Selection {
  const read = (value ?? {}) as { quote?: unknown; text?: unknown; reason?: unknown };
  const quote = (read.quote ?? {}) as Record<string, unknown>;
  if (
    typeof read.text === 'string' &&
    typeof quote.exact === 'string' &&
    quote.exact !== '' &&
    typeof quote.prefix === 'string' &&
    typeof quote.suffix === 'string' &&
    isPosition(quote.start) &&
    isPosition(quote.end) &&
    quote.end - quote.start === quote.exact.length
  ) {
    const { exact, prefix, suffix, start, end } = quote;
    return { quote: { exact, prefix, suffix, start, end }, text: read.text || exact };
  }
  const reason = UNSELECTED.find((each) => each === read.reason);
  return reason === undefined ? NO_SELECTION : { quote: null, reason };
}

/**
 * Reads the page in the tab: its metadata first, then its selection, then its article, which a large or slow page
 * may not give in time. A page the extension can't reach, or whose metadata doesn't come back, can't be read.
 */
export async function readPage(tabId: number, deps: ReadDeps): Promise<PageRead> {
  let metadata: unknown;
  try {
    metadata = await deps.execute(tabId, METADATA_SCRIPT);
  } catch {
    return { readable: false };
  }
  if (!isMetadata(metadata)) return { readable: false };
  const selection =
    deps.selection === false
      ? NO_SELECTION
      : asSelection(await deps.execute(tabId, SELECTION_SCRIPT).catch(() => null));
  if (deps.article === false) {
    return {
      readable: true,
      page: { ...metadata, selection, article: { article: null, reason: 'not-read' } },
    };
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<ArticleRead>((resolve) => {
    timer = setTimeout(() => {
      resolve({ article: null, reason: 'timed-out' });
    }, deps.articleMs ?? ARTICLE_MS);
  });
  const article = await Promise.race([
    deps.execute(tabId, ARTICLE_SCRIPT).then(asArticle, () => asArticle(null)),
    late,
  ]);
  clearTimeout(timer);
  return { readable: true, page: { ...metadata, selection, article } };
}

/** The page values a mapping fills fields from. */
export function pageValues(page: PageValues, note = ''): Values {
  const values: Values = {};
  const put = (id: ValueId, value: string | number | null) => {
    if (value !== null && value !== '') values[id] = value;
  };
  put('page_address', page.canonical ?? page.address);
  put('page_title', page.title);
  put('page_description', page.description);
  put('page_author', page.author);
  put('page_date', page.published);
  put('page_image', page.image);
  put('page_language', page.language);
  put('site_name', page.siteName);
  put('your_note', note.trim());
  if (page.article.article !== null) {
    put('article_text', page.article.article.markdown);
    put('word_count', page.article.article.wordCount);
  }
  return values;
}
