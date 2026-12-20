import type { components } from '@withmarfa/client';
import { canWrite } from './scopes';
import type { Kind } from './sources';

type ListedType = components['schemas']['ListedType'];
type FieldDefinition = components['schemas']['FieldDefinition'];

export type FieldType = FieldDefinition['type'];

export interface Field {
  name: string;
  label: string;
  type: FieldType;
  /** `bcp47`, `iso3166`, `currency` or `phone`, which stay a string's format. */
  format: string | null;
  required: boolean;
  enumValues: string[];
  statusValues: string[];
  /** In Unicode characters. */
  maxLength: number;
  minimum: number | null;
  maximum: number | null;
}

/**
 * A type with what it inherits resolved: `GET /types` lists the types Marfa ships with their inherited fields, but a
 * plugin's types with only their own.
 */
export interface ResolvedType {
  id: string;
  label: string;
  icon: string | null;
  creatable: boolean;
  /** An item can be in it, as Series and Album can, so it isn't something saved from a page. */
  container: boolean;
  /** The type, then each type above it. */
  chain: string[];
  /** Inherited fields first, each where the topmost type declares it. */
  fields: Map<string, Field>;
}

export type Catalog = Map<string, ResolvedType>;

/** Marfa's default `max_length` on the body field and on any other string field. */
const LONGEST_BODY = 1_000_000;
const LONGEST_STRING = 100_000;
/** These formats become the field's `type` in what Marfa answers. */
const FORMAT_TYPES = new Set(['url', 'email', 'date', 'thumbnail']);

function labelFrom(name: string): string {
  return name
    .split(/[._]/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** Each type's chain up to its root, or nothing when a parent is missing or the chain loops. */
function chainOf(id: string, byId: Map<string, ListedType>): string[] | null {
  const chain: string[] = [];
  for (let at: string | undefined = id; at !== undefined; at = byId.get(at)?.parent) {
    if (!byId.has(at) || chain.includes(at)) return null;
    chain.push(at);
  }
  return chain;
}

/** The types `GET /types` listed, with their inherited fields and hints. A type whose chain is broken is left out. */
export function typeCatalog(listed: readonly ListedType[]): Catalog {
  const byId = new Map(listed.map((type) => [type.id, type]));
  const catalog: Catalog = new Map();
  for (const listedType of listed) {
    const chain = chainOf(listedType.id, byId);
    if (chain === null) continue;
    const types = chain.map((id) => byId.get(id)).filter((type) => type !== undefined);
    const hint = (name: 'body_field' | 'icon') =>
      types.map((type) => type.display_hints?.[name]).find((value) => typeof value === 'string');
    const body = hint('body_field');
    const fields = new Map<string, Field>();
    for (const type of [...types].reverse()) {
      for (const [name, definition] of Object.entries(type.fields)) {
        const above = fields.get(name);
        const format = definition.format ?? null;
        fields.set(name, {
          name,
          label: definition.label ?? above?.label ?? labelFrom(name),
          type:
            format !== null && FORMAT_TYPES.has(format) ? (format as FieldType) : definition.type,
          format: format !== null && !FORMAT_TYPES.has(format) ? format : null,
          required: definition.required === true || above?.required === true,
          enumValues: definition.enum_values ?? above?.enumValues ?? [],
          statusValues: [
            ...(above?.statusValues ?? []),
            ...(definition.status_values ?? []).map((status) => status.value),
          ],
          maxLength: definition.max_length ?? (name === body ? LONGEST_BODY : LONGEST_STRING),
          minimum: definition.minimum ?? above?.minimum ?? null,
          maximum: definition.maximum ?? above?.maximum ?? null,
        });
      }
    }
    catalog.set(listedType.id, {
      id: listedType.id,
      label: listedType.label ?? labelFrom(listedType.id.split('.').at(-1) ?? listedType.id),
      icon: hint('icon') ?? null,
      creatable: listedType.creatable,
      container: listedType.roles?.includes('container') === true,
      chain,
      fields,
    });
  }
  return catalog;
}

const NOT_OFFERED = /^(system|app|marfa)\./;

/**
 * Whether items of a kind can be saved as `type`: one a person can create, with a URL field for a page, an
 * article or a link, and an image file type for an image. A file type takes only an image, whose bytes it holds,
 * and a container, such as a series, isn't a page.
 */
export function suits(kind: Kind, type: ResolvedType): boolean {
  if (!type.creatable || NOT_OFFERED.test(type.id)) return false;
  const isFile = type.chain.includes('core.file') && type.fields.has('blob_ref');
  switch (kind) {
    case 'highlight':
      return type.id === 'core.highlight';
    case 'image':
      return isFile && type.chain.includes('core.file.image');
    default:
      return !isFile && !type.container && type.fields.get('url')?.type === 'url';
  }
}

export interface TypeChoice {
  id: string;
  label: string;
  icon: string | null;
  /** `false` until the owner allows the extension this type in Marfa (Allow in Marfa). */
  canWrite: boolean;
}

export function typeChoice(type: ResolvedType, scope: string): TypeChoice {
  return { id: type.id, label: type.label, icon: type.icon, canWrite: canWrite(scope, type.id) };
}

/** The types a kind's Type menu offers, by label. */
export function typeChoices(kind: Kind, catalog: Catalog, scope: string): TypeChoice[] {
  return [...catalog.values()]
    .filter((type) => suits(kind, type))
    .map((type) => typeChoice(type, scope))
    .sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
}
