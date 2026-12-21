import { newDraft, toSend, type Drafts, type PopupDraft } from './draft';
import { highlightCommand, menuClick, type ClickInfo, type ClickTab, type MenuClick } from './menu';
import type { Answer } from './messages';
import type { PageRead } from './page-read';
import { ProblemError, type Problem } from './problems';
import type { PageSaved } from './save';
import { NO_SELECTION, type Selection, type Unselected } from './selection';
import { SignedOutError } from './session';
import type { Settings } from './settings';

/** What the pill drawn where the owner clicked says, and how long it stays. */
export interface PillView {
  saved: boolean;
  words: string;
  hint: string | null;
  ms: number;
}

export type MenuSaved =
  | 'saved'
  | 'in-bin'
  | 'unreadable'
  | { unselected: Unselected }
  /** The page is saved, but its highlight isn't, for this reason when one is known. */
  | { notHighlighted: Problem | null };

export interface MenuSaveDeps {
  answer: Answer;
  /** `article: false` reads the page without its article, which takes longest. */
  readPage: (tabId: number, parts?: { article?: false }) => Promise<PageRead>;
  drafts: Pick<Drafts, 'load' | 'keep' | 'drop'>;
  settings: () => Promise<Settings>;
  newId: () => string;
}

export interface MenuClickDeps extends MenuSaveDeps {
  /** Runs `findTarget` in the frame clicked, which also marks where the pill for `id` goes. */
  find: (click: MenuClick, id: string) => Promise<string | null>;
  /** Runs `drawPill` in the frame clicked. */
  pill: (click: MenuClick, view: PillView, id: string) => Promise<void>;
  /** The images saving now, by tab and address, and the tabs whose selection is being highlighted. */
  saving: Set<string>;
}

/**
 * The tab's popup draft when it has one, so the menu and the popup save one page as one item. A new one keeps the
 * Article text choice, which the save turns off for a page with no article, as the popup does.
 */
export function menuDraft(
  stored: PopupDraft | null,
  { id, settings }: { id: string; settings: Settings },
): PopupDraft {
  return (
    stored ??
    newDraft({ id, page: settings.kinds.page, articleText: settings.articleText, hasArticle: true })
  );
}

const MOST_LINK_TEXT = 200;

/** A link's text as a title: one line, cut at a word. */
export function linkText(text: string | null | undefined): string | null {
  const line = text?.replace(/\s+/g, ' ').trim() ?? '';
  if (line === '') return null;
  if (line.length <= MOST_LINK_TEXT) return line;
  const cut = line.slice(0, MOST_LINK_TEXT);
  const space = cut.lastIndexOf(' ');
  return `${(space > 0 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** A selection to save as a highlight with its page, and the page as read already when it is saved. */
interface WithHighlight {
  selection: Selection;
  id: string;
  read: PageRead | null;
}

function menuSaved(saved: PageSaved): MenuSaved {
  if (saved.existing && saved.page.state === 'trashed') return 'in-bin';
  return saved.afterSaveFailed === undefined ? 'saved' : { notHighlighted: saved.afterSaveFailed };
}

async function savePageFromMenu(
  click: MenuClick,
  deps: MenuSaveDeps,
  highlight: WithHighlight | null = null,
): Promise<MenuSaved> {
  const [stored, settings] = await Promise.all([
    deps.drafts.load(click.tabId, click.address),
    deps.settings(),
  ]);
  const draft = menuDraft(stored, { id: deps.newId(), settings });
  if (stored === null) await deps.drafts.keep(click.tabId, click.address, draft);
  const read = highlight?.read ?? (await deps.readPage(click.tabId));
  if (!read.readable) return 'unreadable';
  const { make, draft: sent } = toSend(draft);
  if (make !== null) {
    await deps.answer({ kind: 'new-collection', title: make.title ?? '', id: make.id });
  }
  if (read.page.article.article === null) sent.articleText = false;
  if (highlight !== null) sent.highlight = highlight.id;
  const page = { ...read.page, selection: highlight?.selection ?? NO_SELECTION };
  const saved = await deps.answer({ kind: 'save-page', tabId: click.tabId, page, draft: sent });
  await deps.drafts.drop(click.tabId);
  return menuSaved(saved);
}

/**
 * Saves the selection as a highlight, with its page when the page isn't saved yet. The selection is read first,
 * without the article, so a page already saved needs no more; a page to save is read again in full.
 */
async function highlightFromMenu(click: MenuClick, deps: MenuSaveDeps): Promise<MenuSaved> {
  if (!(await deps.settings()).kinds.highlight.enabled) {
    throw new ProblemError({ kind: 'highlights-off' });
  }
  if (click.frameId !== 0) return { unselected: 'frame' };
  const quick = await deps.readPage(click.tabId, { article: false });
  if (!quick.readable) return 'unreadable';
  const { selection } = quick.page;
  if (selection.quote === null) return { unselected: selection.reason };
  const found = await deps.answer({ kind: 'lookup', tabId: click.tabId, page: quick.page });
  const read = found.state === 'saved' ? quick : null;
  return savePageFromMenu(click, deps, { selection, id: deps.newId(), read });
}

/** Saves what the owner clicked. `found` is the link's text or the image's alt text, when the page gave it. */
export async function saveFromMenu(
  click: MenuClick,
  found: string | null,
  deps: MenuSaveDeps,
): Promise<MenuSaved> {
  switch (click.kind) {
    case 'page':
      return savePageFromMenu(click, deps);
    case 'highlight':
      return highlightFromMenu(click, deps);
    case 'link':
      await deps.answer({
        kind: 'save-link',
        link: { address: click.address, text: linkText(found) ?? linkText(click.selection) },
        page: click.page,
      });
      return 'saved';
    case 'image':
      await deps.answer({
        kind: 'save-image',
        tabId: click.tabId,
        image: { address: click.address, alt: found },
        page: click.page,
      });
      return 'saved';
  }
}

const SAVED_MS = 1_500;
/** Longer than any save, which replaces it. */
const SAVING_MS = 60_000;
/** Long enough to read a problem and its hint. */
const PROBLEM_MS = 5_000;
const TOOLBAR = 'click Marfa for Chrome in the toolbar.';

function problem(words: string, hint: string | null = null): PillView {
  return { saved: false, words, hint, ms: PROBLEM_MS };
}

function problemFor(error: unknown): PillView {
  if (error instanceof SignedOutError) {
    return error.lapsed
      ? problem('Your sign-in to Marfa ended', `To sign in again, ${TOOLBAR}`)
      : problem('Not connected to a Marfa', `To connect, ${TOOLBAR}`);
  }
  const found = error instanceof ProblemError ? error.problem : null;
  switch (found?.kind) {
    case 'unreachable':
      return problem('Can’t connect to your Marfa');
    case 'no-image':
      return problem(
        'Can’t get this image',
        found.needsAccess
          ? 'To save images from other sites, allow access to all sites in Settings.'
          : null,
      );
    case 'not-image':
      return problem('Can’t save this kind of image');
    case 'image-too-large':
      return problem('This image is larger than 50 MB');
    case 'no-type':
      return problem('No type to save this as', 'Choose one in Settings.');
    case 'not-allowed':
      return problem('Not allowed to save this type', 'Allow it in Marfa from Settings.');
    case 'highlights-off':
      return problem('Highlights are turned off', 'Turn them on in Settings.');
    case 'missing-field':
      return problem(
        `Can’t save without ${found.field}`,
        'Choose where it comes from in Settings.',
      );
    default:
      return problem('Your Marfa didn’t save this');
  }
}

const UNSELECTED: Record<Unselected, string> = {
  none: 'Select text to highlight',
  blank: 'Select text to highlight',
  field: 'Can’t highlight text you’re editing',
  editable: 'Can’t highlight text you’re editing',
  frame: 'Can’t highlight text in this part of the page',
  'too-long': 'This selection is too long to highlight',
};

export function pillFor(result: MenuSaved | 'saving' | { error: unknown }): PillView {
  if (typeof result === 'object' && 'unselected' in result) {
    return problem(UNSELECTED[result.unselected]);
  }
  if (typeof result === 'object' && 'notHighlighted' in result) {
    const failed = result.notHighlighted;
    const why = problemFor(failed === null ? null : new ProblemError(failed));
    const reason = failed === null || failed.kind === 'not-saved' ? null : `${why.words}.`;
    return problem('The page is saved, but not the highlight', why.hint ?? reason);
  }
  switch (result) {
    case 'saving':
      return { saved: false, words: 'Saving…', hint: null, ms: SAVING_MS };
    case 'saved':
      return { saved: true, words: 'Saved', hint: null, ms: SAVED_MS };
    case 'in-bin':
      return problem('This page is in the Bin', `To restore it, ${TOOLBAR}`);
    case 'unreadable':
      return problem('Can’t save this page');
    default:
      return problemFor(result.error);
  }
}

/**
 * Handles a click on one of the menu's items: reads what was clicked while the pointer is still over it, saves it,
 * and draws the pill there. An image, which takes longest, shows Saving… first, and Save Image again for the same
 * image in the same tab does nothing until it is saved, as Highlight does for the tab. It never throws, since
 * nothing awaits it but Chrome.
 */
export async function onMenuClick(
  info: ClickInfo,
  tab: ClickTab | undefined,
  deps: MenuClickDeps,
): Promise<void> {
  await onClick(menuClick(info, tab), deps);
}

/** Handles ⌃⇧H as Highlight in the menu, for the active tab. */
export async function onHighlightCommand(
  tab: ClickTab | undefined,
  deps: MenuClickDeps,
): Promise<void> {
  await onClick(highlightCommand(tab), deps);
}

function busyKey(click: MenuClick): string | null {
  if (click.kind === 'image') return `${String(click.tabId)} ${click.address}`;
  return click.kind === 'highlight' ? `${String(click.tabId)} highlight` : null;
}

async function onClick(click: MenuClick | null, deps: MenuClickDeps): Promise<void> {
  if (click === null) return;
  const busy = busyKey(click);
  if (busy !== null) {
    if (deps.saving.has(busy)) return;
    deps.saving.add(busy);
  }
  const id = deps.newId();
  try {
    const found = await deps.find(click, id).catch(() => null);
    if (click.kind === 'image')
      await deps.pill(click, pillFor('saving'), id).catch(() => undefined);
    let result: MenuSaved | { error: unknown };
    try {
      result = await saveFromMenu(click, found, deps);
    } catch (error) {
      result = { error };
    }
    await deps.pill(click, pillFor(result), id).catch(() => undefined);
  } finally {
    if (busy !== null) deps.saving.delete(busy);
  }
}
