import { parseDate, parseDay } from './dates';
import { languageTag } from './page-values';
import { cleanTags, DEFAULT_TYPES, type KindSettings, type Settings, type Tier } from './settings';
import {
  defaultValue,
  isInternal,
  isVerbatim,
  isLocked,
  KINDS,
  offeredValues,
  templateValues,
  valueKind,
  type FieldSource,
  type Kind,
  type ValueId,
  type ValueKind,
  type Values,
} from './sources';
import { renderTemplate, templateProblem } from './template';
import {
  suits,
  typeChoice,
  typeChoices,
  type Catalog,
  type Field,
  type FieldType,
  type ResolvedType,
  type TypeChoice,
} from './types';

/** The sources a field's menu offers. */
export interface Sources {
  values: ValueId[];
  fixed: boolean;
  template: boolean;
  nothing: boolean;
}

export interface FieldRow {
  field: string;
  label: string;
  type: FieldType;
  required: boolean;
  locked: boolean;
  source: FieldSource;
  sources: Sources;
}

function fitting(field: Field): ValueKind[] {
  switch (field.type) {
    case 'string':
      if (field.format === 'bcp47') return ['language'];
      return field.format === null
        ? ['text', 'url', 'datetime', 'integer', 'language', 'color']
        : [];
    case 'url':
      return ['url'];
    case 'datetime':
    case 'date':
      return ['datetime'];
    case 'integer':
    case 'number':
      return ['integer'];
    case 'enum':
      return ['color'];
    default:
      return [];
  }
}

const TAKES_FIXED = new Set<FieldType>([
  'string',
  'url',
  'email',
  'datetime',
  'date',
  'integer',
  'number',
  'boolean',
  'enum',
  'status',
]);

function sourcesFor(kind: Kind, field: Field): Sources {
  const kinds = fitting(field);
  const plain = (field.type === 'string' && field.format === null) || field.type === 'url';
  return {
    values: offeredValues(kind).filter((id) => kinds.includes(valueKind(id))),
    fixed: TAKES_FIXED.has(field.type),
    template: plain || field.type === 'email',
    nothing: !field.required,
  };
}

function fits(source: FieldSource, sources: Sources): boolean {
  if (source === null) return sources.nothing;
  if ('from' in source) return sources.values.includes(source.from);
  return 'fixed' in source ? sources.fixed : sources.template;
}

/** Where a field comes from: its lock, else the owner's choice while it still fits, else the value of the same name. */
function sourceOf(kind: Kind, settings: KindSettings, field: Field, sources: Sources): FieldSource {
  const named = defaultValue(kind, field.name);
  if (isLocked(kind, field.name)) return named === null ? null : { from: named };
  const stored = Object.hasOwn(settings.fields, field.name)
    ? settings.fields[field.name]
    : undefined;
  if (stored !== undefined && fits(stored, sources)) return stored;
  if (named !== null && sources.values.includes(named)) return { from: named };
  return null;
}

/** The fields Settings lists for a kind, with the source each takes and the sources it may take. */
export function fieldRows(kind: Kind, settings: KindSettings, type: ResolvedType): FieldRow[] {
  return [...type.fields.values()]
    .filter((field) => !isInternal(kind, field.name))
    .map((field) => {
      const locked = isLocked(kind, field.name);
      const offered = sourcesFor(kind, field);
      const source = sourceOf(kind, settings, field, offered);
      return {
        field: field.name,
        label: field.label,
        type: field.type,
        required: field.required,
        locked,
        source,
        sources: locked
          ? {
              values: source !== null && 'from' in source ? [source.from] : [],
              fixed: false,
              template: false,
              nothing: false,
            }
          : offered,
      };
    });
}

const SKIP = Symbol('skip');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_3166 = /^[A-Z]{2}$/;
const CURRENCY = /^[A-Z]{3}$/;

function inRange(field: Field, number: number): number | typeof SKIP {
  if (!Number.isFinite(number)) return SKIP;
  if (field.type === 'integer' && !Number.isInteger(number)) return SKIP;
  if (field.minimum !== null && number < field.minimum) return SKIP;
  if (field.maximum !== null && number > field.maximum) return SKIP;
  return number;
}

/** A value as the field takes it, or `SKIP` when it doesn't fit. */
function coerce(field: Field, value: string | number): unknown {
  const text = String(value).trim();
  switch (field.type) {
    case 'string': {
      const fitted = Array.from(text).slice(0, field.maxLength).join('');
      if (field.format === 'bcp47') return languageTag(text) ?? SKIP;
      if (field.format === 'iso3166') return ISO_3166.test(text) ? text : SKIP;
      if (field.format === 'currency') return CURRENCY.test(text) ? text : SKIP;
      return fitted;
    }
    case 'url':
      return Array.from(text).length <= field.maxLength && URL.canParse(text) ? text : SKIP;
    case 'email':
      return EMAIL.test(text) ? text : SKIP;
    case 'datetime':
      return parseDate(text) ?? SKIP;
    case 'date':
      return parseDay(text) ?? SKIP;
    case 'integer':
    case 'number':
      return text === '' ? SKIP : inRange(field, Number(text));
    case 'boolean':
      return text === 'true' ? true : text === 'false' ? false : SKIP;
    case 'enum':
      return field.enumValues.includes(text) ? text : SKIP;
    case 'status':
      return field.statusValues.includes(text) ? text : SKIP;
    default:
      return SKIP;
  }
}

/** Why Settings can't keep a template for one of the kind's fields, or `null` when it can. */
export function templateProblemFor(kind: Kind, template: string): string | null {
  return templateProblem(template, templateValues(kind));
}

function produce(kind: Kind, source: FieldSource, values: Values): string | number | undefined {
  if (source === null) return undefined;
  if ('from' in source) return values[source.from];
  if ('fixed' in source) return source.fixed;
  if (templateProblemFor(kind, source.template) !== null) return undefined;
  const named = templateValues(kind).filter((id) => values[id] !== undefined);
  return renderTemplate(source.template, Object.fromEntries(named.map((id) => [id, values[id]])));
}

/** What the owner chose in the popup for this save, over the kind's settings. */
export interface Placement {
  tier?: Tier;
  collection?: string | null;
  tags?: string[];
}

/** The body of `POST /items` for one save. */
export interface ItemDraft {
  type: string;
  properties: Record<string, unknown>;
  tier: Tier;
  tags?: string[];
  edges?: Partial<Record<'in-collection' | 'excerpt-of', string[]>>;
}

export interface MapInput {
  kind: Kind;
  settings: KindSettings;
  type: ResolvedType;
  values: Values;
  placement?: Placement;
  /** The tier of the page a highlight comes from, for Same as Page. */
  pageTier?: Tier;
}

export interface Mapped {
  item: ItemDraft;
  /** Fields whose value didn't fit, such as a date the page wrote in a way no one reads. */
  skipped: string[];
  /** Required fields left empty, which Marfa refuses: the save stops and names them. */
  missing: string[];
}

/**
 * One save's item, from the kind's mapping and the values. Empty values and values that don't fit are left out. A
 * required title with nothing to fill it takes the saved thing's address.
 */
export function mapItem({
  kind,
  settings,
  type,
  values,
  placement = {},
  pageTier,
}: MapInput): Mapped {
  const properties: Record<string, unknown> = {};
  const skipped: string[] = [];
  for (const field of type.fields.values()) {
    const source = sourceOf(kind, settings, field, sourcesFor(kind, field));
    const raw = produce(kind, source, values);
    if (source !== null && 'template' in source && raw === undefined) skipped.push(field.name);
    const verbatim = isVerbatim(source) && typeof raw === 'string';
    if (raw === undefined || (verbatim ? raw === '' : String(raw).trim() === '')) continue;
    const value = verbatim ? raw : coerce(field, raw);
    if (value === SKIP) skipped.push(field.name);
    else properties[field.name] = value;
  }
  const title = type.fields.get('title');
  const address = values[defaultValue(kind, 'url') ?? 'page_address'];
  if (title?.required === true && !Object.hasOwn(properties, 'title') && address !== undefined) {
    const value = coerce(title, address);
    if (value !== SKIP) properties.title = value;
  }
  const missing = [...type.fields.values()]
    .filter((field) => field.required && !Object.hasOwn(properties, field.name))
    .map((field) => field.name);
  const tier =
    placement.tier ?? (settings.tier === 'page' ? (pageTier ?? 'library') : settings.tier);
  const collection =
    placement.collection === undefined ? settings.collection : placement.collection;
  const tags = cleanTags(placement.tags ?? settings.tags);
  const item: ItemDraft = { type: type.id, properties, tier };
  if (tags.length > 0) item.tags = tags;
  if (collection !== null) item.edges = { 'in-collection': [collection] };
  return { item, skipped, missing };
}

/** Why a kind saves as its default type instead of the one chosen. */
export interface Fallback {
  from: string;
  reason: 'missing' | 'unsuitable';
}

/**
 * The kind's settings on another type. A field choice stays while the new type has a field of the same name and
 * kind that can take it; the rest go.
 */
export function withType(
  kind: Kind,
  settings: KindSettings,
  catalog: Catalog,
  type: string,
): KindSettings {
  const before = catalog.get(settings.type)?.fields;
  const after = catalog.get(type)?.fields;
  const fields = Object.entries(settings.fields).filter(([name, source]) => {
    const field = after?.get(name);
    const was = before?.get(name);
    if (field === undefined || !fits(source, sourcesFor(kind, field))) return false;
    return was === undefined || (was.type === field.type && was.format === field.format);
  });
  return { ...settings, type, fields: Object.fromEntries(fields) };
}

export type Resolved = (
  | { type: ResolvedType; settings: KindSettings; fallback?: Fallback }
  | { type: null; settings: KindSettings; fallback: Fallback }
) & {
  /** The collection chosen in settings, when it isn't one in this Marfa; the kind saves to None instead. */
  missingCollection?: string;
};

/**
 * The type and collection a kind saves to. A chosen type Marfa no longer has, or that no longer suits the kind,
 * gives way to the default type. A collection that isn't among `collections`, such as one synced from a profile
 * on another Marfa, gives way to None.
 */
export function resolveKind(
  kind: Kind,
  stored: KindSettings,
  catalog: Catalog,
  collections: ReadonlySet<string>,
): Resolved {
  const gone =
    stored.collection !== null && !collections.has(stored.collection) ? stored.collection : null;
  const settings = gone === null ? stored : { ...stored, collection: null };
  const extra = gone === null ? {} : { missingCollection: gone };
  const chosen = catalog.get(settings.type);
  if (chosen !== undefined && suits(kind, chosen)) return { type: chosen, settings, ...extra };
  const fallback: Fallback = { from: settings.type, reason: chosen ? 'unsuitable' : 'missing' };
  const standard = catalog.get(DEFAULT_TYPES[kind]);
  if (standard === undefined || !suits(kind, standard) || standard.id === settings.type) {
    return { type: null, settings, fallback, ...extra };
  }
  const moved = withType(kind, settings, catalog, standard.id);
  return { type: standard, settings: moved, fallback, ...extra };
}

/** The required fields the kind's mapping can never fill: no source, or a fixed value or template that can't. */
function unfillable(kind: Kind, settings: KindSettings, type: ResolvedType): string[] {
  return [...type.fields.values()]
    .filter((field) => field.required && !isInternal(kind, field.name))
    .filter((field) => {
      const source = sourceOf(kind, settings, field, sourcesFor(kind, field));
      const blank =
        source === null ||
        ('fixed' in source && source.fixed.trim() === '') ||
        ('template' in source && source.template.trim() === '');
      if (blank) return field.name !== 'title' || defaultValue(kind, 'url') === null;
      if ('fixed' in source) return coerce(field, source.fixed) === SKIP;
      return 'template' in source && templateProblemFor(kind, source.template) !== null;
    })
    .map((field) => field.name);
}

export interface KindView {
  enabled: boolean;
  /** The type it saves as, or `null` when Marfa has no type for it. */
  type: TypeChoice | null;
  fallback?: Fallback;
  missingCollection?: string;
  /** Required fields the mapping can't fill, so saving stops until the owner chooses a source. */
  missing: string[];
  choices: TypeChoice[];
  tier: KindSettings['tier'];
  collection: string | null;
  tags: string[];
  fields: FieldRow[];
}

/**
 * Everything Settings shows about the kinds, from the settings, Marfa's types, the collections among those the
 * settings name that Marfa has, and what the extension is granted.
 */
export function kindsView(
  settings: Settings,
  catalog: Catalog,
  collections: ReadonlySet<string>,
  scope: string,
): Record<Kind, KindView> {
  const entries = KINDS.map((kind): [Kind, KindView] => {
    const resolved = resolveKind(kind, settings.kinds[kind], catalog, collections);
    const current = resolved.settings;
    const view: KindView = {
      enabled: current.enabled,
      type: resolved.type === null ? null : typeChoice(resolved.type, scope),
      missing: resolved.type === null ? [] : unfillable(kind, current, resolved.type),
      choices: typeChoices(kind, catalog, scope),
      tier: current.tier,
      collection: current.collection,
      tags: current.tags,
      fields: resolved.type === null ? [] : fieldRows(kind, current, resolved.type),
    };
    if (resolved.fallback !== undefined) view.fallback = resolved.fallback;
    if (resolved.missingCollection !== undefined) {
      view.missingCollection = resolved.missingCollection;
    }
    return [kind, view];
  });
  return Object.fromEntries(entries) as Record<Kind, KindView>;
}
