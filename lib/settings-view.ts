import type { FieldRow, KindView } from './mapping';
import { AskError } from './messages';
import { cleanTags, TooLargeError, type KindSettings, type Tier } from './settings';
import { isValueId, KINDS, labelOf, templateValues, type FieldSource, type Kind } from './sources';
import { wordsFor, type Problem } from './problems';
import type { Status } from './session';
import { templateProblem } from './template';

/** Each kind's name in Settings, in the design's words. */
export const KIND_NAMES: Record<Kind, string> = {
  page: 'Page',
  article: 'With article text',
  highlight: 'Highlight',
  image: 'Image',
  link: 'Link',
};

/** What a kind saves, for the notices on its page. */
const SAVES: Record<Kind, string> = {
  page: 'pages',
  article: 'pages with article text',
  highlight: 'highlights',
  image: 'images',
  link: 'links',
};

/** The subtitle of a kind's Type row: what a type needs to be offered. Highlight's type can't change. */
export function typeHint(kind: Kind): string | null {
  switch (kind) {
    case 'highlight':
      return null;
    case 'image':
      return 'An image file type';
    default:
      return 'A type with a URL field';
  }
}

/** Article text owns only its type and fields; tier, collection and tags stay the page's. */
export function placesItems(kind: Kind): boolean {
  return kind !== 'article';
}

/** Page has no switch, because the popup and highlights depend on it, and Article text is the popup's switch. */
export function hasSwitch(kind: Kind): boolean {
  return kind === 'highlight' || kind === 'image' || kind === 'link';
}

export const TIER_LABELS: Record<KindSettings['tier'], string> = {
  page: 'Same as Page',
  library: 'Library',
  feed: 'Feed',
};

export function tierChoices(kind: Kind): KindSettings['tier'][] {
  return kind === 'highlight' ? ['page', 'library', 'feed'] : ['library', 'feed'];
}

/** The route a kind's page is at, so Back returns to the list. */
export function hashOf(kind: Kind | null): string {
  return kind === null ? '' : `#${kind}`;
}

export function routeOf(hash: string): Kind | null {
  const name = hash.replace(/^#\/?/, '');
  return KINDS.find((kind) => kind === name) ?? null;
}

/** One entry in a field's source menu; `separator` draws a line before it. */
export interface SourceOption {
  value: string;
  label: string;
  separator?: true;
}

const FIXED = 'fixed';
const TEMPLATE = 'template';
const NOTHING = 'nothing';

/** The menu value that stands for a source. */
export function sourceValue(source: FieldSource): string {
  if (source === null) return NOTHING;
  if ('from' in source) return `from:${source.from}`;
  return 'fixed' in source ? FIXED : TEMPLATE;
}

/** The sources a field's menu offers, in the design's order: page values, Fixed Value and Template, Nothing. */
export function sourceOptions(row: FieldRow): SourceOption[] {
  const options: SourceOption[] = row.sources.values.map((id) => ({
    value: `from:${id}`,
    label: labelOf(id),
  }));
  const typed: SourceOption[] = [];
  if (row.sources.fixed) typed.push({ value: FIXED, label: sourceLabel({ fixed: '' }) });
  if (row.sources.template) typed.push({ value: TEMPLATE, label: sourceLabel({ template: '' }) });
  const [first, ...rest] = typed;
  if (first) options.push(options.length > 0 ? { ...first, separator: true } : first, ...rest);
  if (row.sources.nothing || options.length === 0) {
    const nothing: SourceOption = { value: NOTHING, label: sourceLabel(null) };
    options.push(options.length > 0 ? { ...nothing, separator: true } : nothing);
  }
  return options;
}

/**
 * The source a menu choice stands for. Fixed Value starts empty; Template starts with the value the field came
 * from, so the owner can add words around it.
 */
export function sourceFromMenu(kind: Kind, value: string, previous: FieldSource): FieldSource {
  if (value === NOTHING) return null;
  if (value === FIXED) return previous !== null && 'fixed' in previous ? previous : { fixed: '' };
  if (value === TEMPLATE) {
    if (previous !== null && 'template' in previous) return previous;
    const from = previous !== null && 'from' in previous ? previous.from : null;
    return {
      template: from !== null && templateValues(kind).includes(from) ? `{{ ${from} }}` : '',
    };
  }
  const id = value.replace(/^from:/, '');
  if (!isValueId(id)) throw new RangeError(`${value} is no source`);
  return { from: id };
}

/** The kind's settings with one field's source changed. */
export function withSource(
  settings: KindSettings,
  field: string,
  source: FieldSource,
): KindSettings {
  return { ...settings, fields: { ...settings.fields, [field]: source } };
}

/**
 * The rows Fields shows, locked fields first: the locked and required fields and those with a source, or every
 * field with Show All. The others come from Nothing until the owner chooses.
 */
export function shownRows(rows: FieldRow[], showAll: boolean): FieldRow[] {
  const shown = showAll
    ? rows
    : rows.filter((row) => row.locked || row.required || row.source !== null);
  return [...shown.filter((row) => row.locked), ...shown.filter((row) => !row.locked)];
}

/** Why a field can't be saved as it is set, in words Settings shows under it, or `null`. */
export function fieldProblem(kind: Kind, row: FieldRow, missing: readonly string[]): string | null {
  if (row.source !== null && 'template' in row.source) {
    const problem = templateProblem(row.source.template, templateValues(kind));
    if (problem !== null) return problem;
  }
  if (!missing.includes(row.field)) return null;
  if (row.source !== null && 'fixed' in row.source && row.source.fixed.trim() !== '') {
    return `${row.label} can’t take this value. Marfa needs one to save.`;
  }
  return `Marfa needs ${row.label} to save. Choose where it comes from.`;
}

/** The words about a kind that its page shows above its settings: why it saves elsewhere, or can't. */
export function kindNotices(kind: Kind, view: KindView): string[] {
  const notices: string[] = [];
  const saves = SAVES[kind];
  if (view.fallback !== undefined) {
    const why =
      view.fallback.reason === 'missing'
        ? `Your Marfa no longer has the type ${view.fallback.from}`
        : `The type ${view.fallback.from} can’t hold ${saves}`;
    notices.push(
      view.type === null
        ? `${why}, and has no type to use instead, so Marfa for Chrome can’t save ${saves}.`
        : `${why}, so ${saves} save as ${view.type.label}.`,
    );
  } else if (view.type === null) {
    notices.push(`Your Marfa has no type for ${saves}.`);
  }
  if (view.missingCollection !== undefined) {
    notices.push(
      `The collection chosen before isn’t in this Marfa, so ${saves} go in no collection.`,
    );
  }
  return notices;
}

/** Why the Items row shows a warning, or `null` when the kind saves as set. */
export function kindWarning(kind: Kind, view: KindView): string | null {
  if (view.type !== null && !view.type.canWrite) return `Can’t save ${view.type.label} yet`;
  if (view.missing.length > 0) return 'Some fields need a source.';
  return kindNotices(kind, view)[0] ?? null;
}

/** The type under a kind's name in Items, left out when it only repeats the name, as Highlight and Image do. */
export function itemSubtitle(kind: Kind, view: KindView | null): string | null {
  const label = view?.type?.label ?? null;
  return label === KIND_NAMES[kind] ? null : label;
}

/** The words for a locked field's source, or a source a menu doesn't offer. */
export function sourceLabel(source: FieldSource): string {
  if (source === null) return 'Nothing';
  if ('from' in source) return labelOf(source.from);
  return 'fixed' in source ? 'Fixed Value' : 'Template';
}

/** Why a change couldn't be kept, in words Settings shows. */
export function saveProblem(error: unknown): string {
  return error instanceof TooLargeError
    ? 'This is too long to keep. Shorten a fixed value or template.'
    : 'Couldn’t keep this change. Try again in a minute.';
}

/** Why Allow in Marfa stopped short of Marfa's page, in words Settings shows. */
export function allowProblem(error: unknown): string {
  if (error instanceof AskError && error.signedOut) return 'Sign in again to allow this type.';
  return 'Couldn’t allow this type. Try again in a minute.';
}

/**
 * Whether the focused text field holds typing a redraw would lose: any text field, and the tags field (`key`
 * `tags`) while it holds text not yet made a tag.
 */
export function holdsTyping(key: string | undefined, value: string): boolean {
  return key !== 'tags' || value !== '';
}

/** What the Items row shows after the name: the tier, or nothing for Article text. */
export function tierBadge(kind: Kind, tier: KindSettings['tier']): Tier | 'page' | null {
  return placesItems(kind) ? tier : null;
}

/** The tags the owner typed, added to those already chosen. Commas separate tags. */
export function addTags(current: readonly string[], typed: string): string[] {
  return cleanTags([...current, ...typed.split(',')]);
}

/** The owner's tags to suggest while typing: the most used first, without those chosen. */
export function tagSuggestions(
  tags: readonly { tag: string; count: number }[],
  chosen: readonly string[],
): string[] {
  return tags.map((entry) => entry.tag).filter((tag) => !chosen.includes(tag));
}

/** One of the owner's collections as the Collection menu lists it. */
export interface CollectionChoice {
  id: string | null;
  label: string;
}

/** None, then the owner's collections, by title; one without a title is Untitled. */
export function collectionChoices(
  collections: readonly { id: string; title: string | null }[],
): CollectionChoice[] {
  return [
    { id: null, label: 'None' },
    ...collections.map((collection) => ({
      id: collection.id,
      label: collection.title ?? 'Untitled',
    })),
  ];
}

/** A shortcut Chrome has for one of the extension's commands. */
export interface ShortcutRow {
  name: string;
  label: string;
  /** As Chrome shows it, or `null` when the owner removed it or another extension holds it. */
  keys: string | null;
}

const COMMAND_LABELS: Record<string, string> = {
  _execute_action: 'Save page',
  'highlight-selection': 'Highlight selection',
};

/** The Shortcuts section's rows from `chrome.commands.getAll()`, in the design's order. */
export function shortcutRows(
  commands: readonly { name?: string; shortcut?: string; description?: string }[],
): ShortcutRow[] {
  const order = Object.keys(COMMAND_LABELS);
  return commands
    .filter((command) => command.name !== undefined)
    .map((command) => {
      const name = command.name ?? '';
      return {
        name,
        label: COMMAND_LABELS[name] ?? command.description ?? name,
        keys: command.shortcut ? command.shortcut : null,
      };
    })
    .sort((a, b) => {
      const at = (row: ShortcutRow) => {
        const index = order.indexOf(row.name);
        return index === -1 ? order.length : index;
      };
      return at(a) - at(b);
    });
}

/** Why Settings can't show the kinds' types and fields, from the connection and the worker's refusal. */
export function viewsNote(state: Status['state'], problem: Problem | null): string {
  if (state === 'none') return 'Connect to your Marfa to choose how each item is saved.';
  if (state === 'lapsed') return 'Sign in again to choose how each item is saved.';
  return problem === null
    ? 'Couldn’t read your Marfa’s types. Try again in a minute.'
    : wordsFor(problem);
}
