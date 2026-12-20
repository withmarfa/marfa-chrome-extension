/** The kinds of thing the extension saves, each with its own settings. */
export const KINDS = ['page', 'article', 'highlight', 'image', 'link'] as const;
export type Kind = (typeof KINDS)[number];

/** What a value holds, which decides the fields it can fill. */
export type ValueKind = 'text' | 'url' | 'datetime' | 'integer' | 'language' | 'color';

interface ValueInfo {
  label: string;
  kind: ValueKind;
  /** The one kind that offers it; a value without it is offered by every kind. */
  only?: Kind;
  /** Filled by the extension for a locked field and never offered as a choice. */
  internal?: true;
  notInTemplates?: true;
  /** Kept as it is, whitespace included: Marfa stores it as sent, and finding the passage compares it exactly. */
  verbatim?: true;
}

/**
 * Every value a field can come from, by the name a template uses for it. The labels are the design's words
 * (Settings, a field's source).
 */
export const VALUES = {
  page_address: { label: 'Page Address', kind: 'url' },
  page_title: { label: 'Page Title', kind: 'text' },
  page_description: { label: 'Page Description', kind: 'text' },
  page_author: { label: 'Page Author', kind: 'text' },
  page_date: { label: 'Page Date', kind: 'datetime' },
  page_image: { label: 'Page Image', kind: 'url' },
  page_language: { label: 'Page Language', kind: 'language' },
  site_name: { label: 'Site Name', kind: 'text' },
  your_note: { label: 'Your Note', kind: 'text' },
  article_text: { label: 'Article Text', kind: 'text', only: 'article', notInTemplates: true },
  word_count: { label: 'Word Count', kind: 'integer', only: 'article', notInTemplates: true },
  link_address: { label: 'Link Address', kind: 'url', only: 'link' },
  link_text: { label: 'Link Text', kind: 'text', only: 'link' },
  image_address: { label: 'Image Address', kind: 'url', only: 'image' },
  image_alt_text: { label: 'Image Alt Text', kind: 'text', only: 'image' },
  image_file: { label: 'Image File', kind: 'text', only: 'image', internal: true },
  image_mime_type: { label: 'Image Format', kind: 'text', only: 'image', internal: true },
  image_size: { label: 'Image Size', kind: 'integer', only: 'image', internal: true },
  image_width: { label: 'Image Width', kind: 'integer', only: 'image', internal: true },
  image_height: { label: 'Image Height', kind: 'integer', only: 'image', internal: true },
  your_selection: { label: 'Your Selection', kind: 'text', only: 'highlight' },
  chosen_color: { label: 'Chosen Color', kind: 'color', only: 'highlight' },
  anchor_exact: { label: 'Quote', kind: 'text', only: 'highlight', internal: true, verbatim: true },
  anchor_prefix: {
    label: 'Quote Prefix',
    kind: 'text',
    only: 'highlight',
    internal: true,
    verbatim: true,
  },
  anchor_suffix: {
    label: 'Quote Suffix',
    kind: 'text',
    only: 'highlight',
    internal: true,
    verbatim: true,
  },
  anchor_locator: { label: 'Locator', kind: 'text', only: 'highlight', internal: true },
  anchor_start: { label: 'Start', kind: 'text', only: 'highlight', internal: true },
  anchor_end: { label: 'End', kind: 'text', only: 'highlight', internal: true },
} as const satisfies Record<string, ValueInfo>;

export type ValueId = keyof typeof VALUES;

/** The values of one save, by name; a value that is missing or empty fills nothing. */
export type Values = Partial<Record<ValueId, string | number>>;

export function isValueId(name: string): name is ValueId {
  return Object.hasOwn(VALUES, name);
}

function infoOf(id: ValueId): ValueInfo {
  return VALUES[id];
}

/** The values a kind's fields can be set to come from, in the design's order. */
export function offeredValues(kind: Kind): ValueId[] {
  return (Object.keys(VALUES) as ValueId[]).filter((id) => {
    const info = infoOf(id);
    return info.internal !== true && (info.only === undefined || info.only === kind);
  });
}

/** The values a kind's templates can name. */
export function templateValues(kind: Kind): ValueId[] {
  return offeredValues(kind).filter((id) => infoOf(id).notInTemplates !== true);
}

export function isVerbatim(source: FieldSource): boolean {
  return source !== null && 'from' in source && infoOf(source.from).verbatim === true;
}

export function valueKind(id: ValueId): ValueKind {
  return infoOf(id).kind;
}

/** A field's source, in the words of Marfa's connector mapping; `null` is Nothing. */
export type FieldSource = { from: ValueId } | { fixed: string } | { template: string } | null;

const SAME_NAME: Record<string, ValueId> = {
  url: 'page_address',
  title: 'page_title',
  description: 'page_description',
  author: 'page_author',
  published_at: 'page_date',
  image_url: 'page_image',
  language: 'page_language',
  site_name: 'site_name',
  publisher: 'site_name',
  notes: 'your_note',
  note: 'your_note',
};

const FROM_PAGE: Record<string, ValueId> = {
  source_url: 'page_address',
  source_title: 'page_title',
  notes: 'your_note',
  note: 'your_note',
};

/** Where each field of a kind's type comes from until the owner chooses: the value of the same name. */
const DEFAULTS: Record<Kind, Record<string, ValueId>> = {
  page: SAME_NAME,
  article: { ...SAME_NAME, body: 'article_text', word_count: 'word_count' },
  highlight: {
    text: 'your_selection',
    color: 'chosen_color',
    note: 'your_note',
    notes: 'your_note',
    exact: 'anchor_exact',
    prefix: 'anchor_prefix',
    suffix: 'anchor_suffix',
    locator_type: 'anchor_locator',
    start_location: 'anchor_start',
    end_location: 'anchor_end',
  },
  link: { ...FROM_PAGE, url: 'link_address', title: 'link_text' },
  image: {
    ...FROM_PAGE,
    url: 'image_address',
    title: 'image_alt_text',
    blob_ref: 'image_file',
    mime_type: 'image_mime_type',
    size_bytes: 'image_size',
    width: 'image_width',
    height: 'image_height',
  },
};

/**
 * Fields whose source can't change (Settings note): a page's or a link's URL, an image's address and file, and a
 * highlight's text, color and anchor, which painting it again needs.
 */
const LOCKED: Record<Kind, readonly string[]> = {
  page: ['url'],
  article: ['url'],
  highlight: [
    'text',
    'color',
    'exact',
    'prefix',
    'suffix',
    'locator_type',
    'start_location',
    'end_location',
  ],
  link: ['url'],
  image: ['url', 'blob_ref', 'mime_type', 'size_bytes', 'width', 'height'],
};

export function defaultValue(kind: Kind, field: string): ValueId | null {
  return Object.hasOwn(DEFAULTS[kind], field) ? (DEFAULTS[kind][field] ?? null) : null;
}

export function isLocked(kind: Kind, field: string): boolean {
  return LOCKED[kind].includes(field);
}

/** A locked field whose value only the extension fills, so Settings doesn't list it. */
export function isInternal(kind: Kind, field: string): boolean {
  const id = defaultValue(kind, field);
  return isLocked(kind, field) && id !== null && infoOf(id).internal === true;
}

export function labelOf(id: ValueId): string {
  return infoOf(id).label;
}
