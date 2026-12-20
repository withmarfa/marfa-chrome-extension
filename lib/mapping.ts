import { parseDate } from './dates';
import { languageTag } from './page-values';
import {
  cleanTags,
  DEFAULT_TYPES,
  type KindSettings,
  type Settings,
  type Tier,
  withType,
} from './settings';
import {
  defaultValue,
  isInternal,
  isLocked,
  KINDS,
  offeredValues,
  valueKind,
  type FieldSource,
  type Kind,
  type ValueId,
  type ValueKind,
  type Values,
} from './sources';
import { renderTemplate } from './template';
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
      return parseDate(text)?.slice(0, 10) ?? SKIP;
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

function produce(source: FieldSource, values: Values): string | number | undefined {
  if (source === null) return undefined;
  if ('from' in source) return values[source.from];
  return 'fixed' in source ? source.fixed : renderTemplate(source.template, values);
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
  edges?: { 'in-collection': string[] };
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
}

/** One save's item, from the kind's mapping and the values. Empty values and values that don't fit are left out. */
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
    const raw = produce(sourceOf(kind, settings, field, sourcesFor(kind, field)), values);
    if (raw === undefined || String(raw).trim() === '') continue;
    const value = coerce(field, raw);
    if (value === SKIP) skipped.push(field.name);
    else properties[field.name] = value;
  }
  const tier =
    placement.tier ?? (settings.tier === 'page' ? (pageTier ?? 'library') : settings.tier);
  const collection =
    placement.collection === undefined ? settings.collection : placement.collection;
  const tags = cleanTags(placement.tags ?? settings.tags);
  const item: ItemDraft = { type: type.id, properties, tier };
  if (tags.length > 0) item.tags = tags;
  if (collection !== null) item.edges = { 'in-collection': [collection] };
  return { item, skipped };
}

/** Why a kind saves as its default type instead of the one chosen. */
export interface Fallback {
  from: string;
  reason: 'missing' | 'unsuitable';
}

export type Resolved =
  | { type: ResolvedType; settings: KindSettings; fallback?: Fallback }
  | { type: null; fallback: Fallback };

/**
 * The type a kind saves as. A chosen type Marfa no longer has, or that no longer suits the kind, gives way to
 * the default type, with the field choices made for the old one dropped.
 */
export function resolveKind(kind: Kind, settings: KindSettings, catalog: Catalog): Resolved {
  const chosen = catalog.get(settings.type);
  if (chosen !== undefined && suits(kind, chosen)) return { type: chosen, settings };
  const fallback: Fallback = { from: settings.type, reason: chosen ? 'unsuitable' : 'missing' };
  const standard = catalog.get(DEFAULT_TYPES[kind]);
  if (standard === undefined || !suits(kind, standard) || standard.id === settings.type) {
    return { type: null, fallback };
  }
  return { type: standard, settings: withType(settings, standard.id), fallback };
}

export interface KindView {
  enabled: boolean;
  /** The type it saves as, or `null` when Marfa has no type for it. */
  type: TypeChoice | null;
  fallback?: Fallback;
  choices: TypeChoice[];
  tier: KindSettings['tier'];
  collection: string | null;
  tags: string[];
  fields: FieldRow[];
}

/** Everything Settings shows about the kinds, from the settings, Marfa's types and what the extension is granted. */
export function kindsView(
  settings: Settings,
  catalog: Catalog,
  scope: string,
): Record<Kind, KindView> {
  const entries = KINDS.map((kind): [Kind, KindView] => {
    const resolved = resolveKind(kind, settings.kinds[kind], catalog);
    const current = resolved.type === null ? settings.kinds[kind] : resolved.settings;
    const view: KindView = {
      enabled: current.enabled,
      type: resolved.type === null ? null : typeChoice(resolved.type, scope),
      choices: typeChoices(kind, catalog, scope),
      tier: current.tier,
      collection: current.collection,
      tags: current.tags,
      fields: resolved.type === null ? [] : fieldRows(kind, current, resolved.type),
    };
    if (resolved.fallback !== undefined) view.fallback = resolved.fallback;
    return [kind, view];
  });
  return Object.fromEntries(entries) as Record<Kind, KindView>;
}
