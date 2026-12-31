import { pageOf } from './draft';
import { Editor, type EditContext } from './edit';
import {
  addHighlight,
  binnedWith,
  deleteHighlight,
  highlightOfPages,
  listHighlights,
  NotThisPageError,
  readHighlightChange,
  readNewHighlight,
  restorePage,
  sameHighlight,
} from './highlights';
import { iconState, type IconState } from './icon';
import type { ImageDeps } from './image';
import { catalogOf, type Features } from './lookup';
import { marfaOver, type Marfa } from './marfa';
import { kindsView, withType, type KindView } from './mapping';
import type { Answer, Answers, Lookup, PageHighlights, Request } from './messages';
import { pageValues, type PageRead, type ReadParts } from './page-read';
import { acceptCanonical, type PageValues } from './page-values';
import { pagePicture } from './picture';
import {
  findCollections,
  knownCollections,
  listCollections,
  listTags,
  newCollection,
} from './pickers';
import type { FromTab } from './router';
import {
  binItems,
  binPage,
  findPage,
  readSaved,
  saveImage,
  saveLink,
  savePage,
  type AfterSaved,
  type SaveContext,
  type SavedPage,
} from './save';
import { Serial } from './serial';
import { SignedOutError, type Session } from './session';
import type { ShownPages } from './shown-pages';
import {
  isItemId,
  loadOnPage,
  loadSettings,
  saveKind,
  typeIsLocked,
  type Settings,
  type SyncArea,
} from './settings';
import type { Kind } from './sources';
import { suits, type Catalog } from './types';
import { loadTypesUsed, rememberType, type UnknownTypes } from './types-used';
import type { WrittenText } from './written';

export type WorkerSession = Pick<
  Session,
  'status' | 'begin' | 'finish' | 'loadUsername' | 'disconnect' | 'withMarfa'
>;

export interface WorkerDeps {
  sync: SyncArea;
  readPage: (tabId: number, parts?: ReadParts) => Promise<PageRead>;
  /** Has the highlighter in the tab read the page's highlights again, running it there first if it isn't. */
  paint: (tabId: number) => Promise<void>;
  /** Has the highlighter in each other tab on the same page read its highlights again. */
  paintSamePage: (tab: FromTab) => Promise<void>;
  /** Sets the tab's toolbar icon and remembers it for the address. */
  showIcon: (tabId: number, address: string, state: IconState) => Promise<void>;
  /** The ways to get an image's bytes from the tab it is in. */
  image: (tabId: number) => ImageDeps;
  /** What each Marfa can do and the types it doesn't have, shared with the tab lookups. */
  features: Features;
  unknownTypes: UnknownTypes;
  written: WrittenText;
  shownPages: Pick<ShownPages, 'of' | 'add'>;
}

/** The owner's Marfa, while connected. */
export async function marfaOf(session: WorkerSession): Promise<Marfa> {
  const status = await session.status();
  if (status.state !== 'connected') throw new SignedOutError(status.state === 'lapsed');
  return marfaOver(status.origin, (use) => session.withMarfa(use));
}

async function contextOf(
  marfa: Marfa,
  {
    sync,
    features,
    unknownTypes,
    written,
  }: Pick<WorkerDeps, 'sync' | 'features' | 'unknownTypes' | 'written'>,
  also: (string | null)[] = [],
): Promise<SaveContext> {
  const [settings, catalog, typesUsed] = await Promise.all([
    loadSettings(sync),
    catalogOf(marfa),
    loadTypesUsed(sync),
  ]);
  const collections = await knownCollections(marfa, settings, catalog, also);
  return { settings, catalog, collections, typesUsed, features, unknownTypes, written };
}

async function kindsOf(
  session: WorkerSession,
  marfa: Marfa,
  settings: Settings,
  catalog: Catalog,
): Promise<Record<Kind, KindView>> {
  const collections = await knownCollections(marfa, settings, catalog);
  const status = await session.status();
  const scope = status.state === 'none' ? '' : status.scope;
  return kindsView(settings, catalog, collections, scope);
}

/**
 * The page's selection, saved as a highlight with the draft's ID, while the Highlight kind is on. A highlight of the
 * page at the same quote and place stands for it, so Highlight sent again after a lost answer makes no second one.
 */
function selectionSaver(marfa: Marfa, context: SaveContext): AfterSaved {
  return async (page, values, draft) => {
    const { selection } = values;
    if (selection.quote === null || !context.settings.kinds.highlight.enabled) return;
    if ((await sameHighlight(marfa, page.id, selection.quote)) !== null) return;
    const made = { id: draft.highlight, quote: selection.quote, text: selection.text };
    await addHighlight(marfa, page, made, pageValues(values), context);
  };
}

/**
 * The saved page a content script is in: found by the address Chrome gives for its frame and the canonical the page
 * names on the same host, read from the tab now. `null` when the page isn't saved, or the tab has moved on.
 */
async function pageAt(
  marfa: Marfa,
  tab: FromTab,
  context: SaveContext,
  readPage: WorkerDeps['readPage'],
  selection = false,
): Promise<{ page: SavedPage; values: PageValues } | null> {
  const read = await readPage(tab.tabId, { article: false, selection });
  if (!read.readable || pageOf(read.page.address) !== pageOf(tab.url)) return null;
  const canonical = URL.canParse(read.page.canonical ?? '')
    ? acceptCanonical(read.page.canonical, tab.url)
    : null;
  const values = { ...read.page, address: tab.url, canonical };
  const found = await findPage(marfa, values, context);
  if (found.state !== 'saved') return null;
  return { page: await readSaved(marfa, found.item.id, context.settings, context.catalog), values };
}

/** Marks `promise` handled now, for one awaited only after earlier work in the item's turn. */
function handled<T>(promise: Promise<T>): Promise<T> {
  promise.catch(() => undefined);
  return promise;
}

/** Whether the page at `address` is saved, for the toolbar icon. */
export async function iconFor(
  session: WorkerSession,
  deps: Pick<WorkerDeps, 'sync' | 'features' | 'unknownTypes'>,
  address: string,
): Promise<IconState> {
  const marfa = await marfaOf(session);
  const [settings, typesUsed] = await Promise.all([
    loadSettings(deps.sync),
    loadTypesUsed(deps.sync),
  ]);
  const found = await findPage(
    marfa,
    { address, canonical: null },
    { settings, typesUsed, features: deps.features, unknownTypes: deps.unknownTypes },
  );
  return iconState(found);
}

/**
 * What the service worker answers each request from the extension's pages. Every write to Marfa happens here, so a
 * write the popup started finishes after the popup closes.
 */
export function answerer(session: WorkerSession, deps: WorkerDeps): Answer {
  const editor = new Editor();
  const pageSaves = new Serial();
  const editContext = (marfa: Promise<Marfa>): Promise<EditContext> =>
    loadSettings(deps.sync).then((settings) => ({
      kinds: settings.kinds,
      catalog: async () => catalogOf(await marfa),
      written: deps.written,
    }));
  /** The saved page the content script is in now, remembered as shown to its document. */
  const savedPageAt = async (tab: FromTab | undefined, selection = false) => {
    if (tab === undefined) throw new NotThisPageError();
    const marfa = await marfaOf(session);
    const context = await contextOf(marfa, deps);
    const at = await pageAt(marfa, tab, context, deps.readPage, selection);
    if (at !== null) await deps.shownPages.add(tab, at.page.id);
    return { marfa, context, at };
  };
  /**
   * A content script's change or delete, made only to a highlight Marfa holds as one of a page its document was
   * shown, which the tab may have left in place since. Chrome can bring a document back from its back/forward cache
   * after another took its place in `shownPages`: then only the page it is in now counts.
   */
  const ownHighlight = async (tab: FromTab | undefined, id: string) => {
    if (tab === undefined || typeof id !== 'string' || !isItemId(id)) throw new NotThisPageError();
    let pages = await deps.shownPages.of(tab);
    if (pages.length === 0) {
      const { at } = await savedPageAt(tab);
      if (at === null) throw new NotThisPageError();
      pages = [at.page.id];
    }
    const marfa = await marfaOf(session);
    return { marfa, held: await highlightOfPages(marfa, id, pages) };
  };
  const answer = async (request: Request, tab?: FromTab): Promise<Answers[Request['kind']]> => {
    switch (request.kind) {
      case 'status':
        return session.status();
      case 'begin':
        return session.begin(request.begin);
      case 'finish':
        return session.finish(request.answer);
      case 'refresh-profile':
        await session.loadUsername();
        return session.status();
      case 'disconnect':
        return { confirmed: await session.disconnect() };
      case 'change-address':
        return { confirmed: await session.disconnect({ forgetAddress: true }) };
      case 'kinds': {
        const marfa = await marfaOf(session);
        const [settings, catalog] = await Promise.all([loadSettings(deps.sync), catalogOf(marfa)]);
        return kindsOf(session, marfa, settings, catalog);
      }
      case 'set-type': {
        const marfa = await marfaOf(session);
        const [settings, catalog] = await Promise.all([loadSettings(deps.sync), catalogOf(marfa)]);
        const type = catalog.get(request.type);
        if (typeIsLocked(request.of) || type === undefined || !suits(request.of, type)) {
          throw new Error(`${request.type} can't hold this kind.`);
        }
        const kind = withType(request.of, settings.kinds[request.of], catalog, type.id);
        await saveKind(deps.sync, request.of, kind);
        const saved = { ...settings, kinds: { ...settings.kinds, [request.of]: kind } };
        return kindsOf(session, marfa, saved, catalog);
      }
      case 'page-values':
        return request.article === false
          ? deps.readPage(request.tabId, { article: false })
          : deps.readPage(request.tabId);
      case 'page-picture':
        return pagePicture(request.page, deps.image(request.tabId));
      case 'lookup': {
        const marfa = await marfaOf(session);
        const context = await contextOf(marfa, deps);
        const found = await findPage(marfa, request.page, context);
        await deps.showIcon(request.tabId, request.page.address, iconState(found));
        if (found.state === 'ready') return found;
        if (found.state === 'saved') void deps.paint(request.tabId);
        const page = await readSaved(marfa, found.item.id, context.settings, context.catalog);
        return { state: found.state, page } satisfies Lookup;
      }
      case 'save-page': {
        // One save of a page at a time, so the popup and the menu saving it together find each other's item.
        const page = pageOf(request.page.address) ?? request.page.address;
        const saved = await pageSaves.run(page, async () => {
          const marfa = await marfaOf(session);
          const context = await contextOf(marfa, deps, [request.draft.collection]);
          const { collection } = request.draft;
          const draft =
            collection === null || context.collections.has(collection)
              ? request.draft
              : { ...request.draft, collection: null };
          const afterSaved = selectionSaver(marfa, context);
          return savePage(marfa, request.page, draft, { ...context, afterSaved }, editor);
        });
        if (!saved.existing) await rememberType(deps.sync, saved.page.type).catch(() => undefined);
        const binned = saved.page.state === 'trashed';
        await deps.showIcon(request.tabId, request.page.address, binned ? 'ready' : 'saved');
        void deps.paint(request.tabId);
        return saved;
      }
      case 'edit-page': {
        // The edit joins the item's turn before any await, as the popup sends each change without waiting.
        const marfa = handled(marfaOf(session));
        const context = handled(editContext(marfa));
        const edited = await editor.edit(marfa, request.edit, context);
        if (request.edit.change.field === 'article') {
          await rememberType(deps.sync, edited.type).catch(() => undefined);
        }
        return edited;
      }
      case 'bin': {
        const marfa = handled(marfaOf(session));
        const binned = await editor.inTurn(request.id, async () => {
          const ready = await marfa;
          return request.rest === true
            ? binItems(ready, await binnedWith(ready, request.id))
            : binPage(ready, request.id, (page) => binnedWith(ready, page));
        });
        await deps.showIcon(request.tabId, request.address, 'ready');
        void deps.paint(request.tabId);
        return binned;
      }
      case 'restore': {
        const marfa = handled(marfaOf(session));
        const [page = ''] = request.ids;
        const restored = await editor.inTurn(page, async () =>
          restorePage(await marfa, request.ids),
        );
        await deps.showIcon(request.tabId, request.address, 'saved');
        void deps.paint(request.tabId);
        return restored;
      }
      case 'collections': {
        const marfa = await marfaOf(session);
        return request.query === undefined
          ? listCollections(marfa)
          : findCollections(marfa, request.query);
      }
      case 'new-collection':
        return newCollection(await marfaOf(session), request.title, request.id);
      case 'tags':
        return listTags(await marfaOf(session));
      case 'save-link': {
        const marfa = await marfaOf(session);
        const context = await contextOf(marfa, deps);
        return saveLink(marfa, request.link, request.page, context, request.id);
      }
      case 'save-image': {
        const marfa = await marfaOf(session);
        const context = await contextOf(marfa, deps);
        return saveImage(
          marfa,
          request.image,
          request.page,
          context,
          deps.image(request.tabId),
          request.id,
        );
      }
      case 'highlights': {
        const marfa = await marfaOf(session);
        const [settings, catalog] = await Promise.all([loadSettings(deps.sync), catalogOf(marfa)]);
        return listHighlights(marfa, request.pageId, { settings, catalog });
      }
      case 'page-highlights': {
        const [settings, { marfa, context, at }] = await Promise.all([
          loadOnPage(deps.sync),
          savedPageAt(tab),
        ]);
        if (at === null) return { settings, saved: false } satisfies PageHighlights;
        const highlights = await listHighlights(marfa, at.page.id, context);
        return { settings, saved: true, highlights };
      }
      case 'add-highlight': {
        const made = readNewHighlight(request.highlight);
        if (made === null) throw new NotThisPageError();
        const { marfa, context, at } = await savedPageAt(tab, true);
        if (at === null) throw new NotThisPageError();
        // The page sends the quote's plain text; the selection, still the quote's, gives it as Markdown.
        const selected = at.values.selection;
        const same =
          selected.quote !== null &&
          selected.quote.start === made.quote.start &&
          selected.quote.end === made.quote.end &&
          selected.quote.exact === made.quote.exact;
        const text = same ? selected.text : made.text;
        const added = await addHighlight(
          marfa,
          at.page,
          { ...made, text },
          pageValues(at.values),
          context,
        );
        if (tab !== undefined) void deps.paintSamePage(tab);
        return added;
      }
      case 'change-highlight': {
        const change = readHighlightChange(request.change);
        if (change === null) throw new NotThisPageError();
        const { marfa, held } = await ownHighlight(tab, request.id);
        const ready = Promise.resolve(marfa);
        const edited = await editor.edit(
          ready,
          { id: request.id, ...held, change },
          editContext(ready),
        );
        if (tab !== undefined) void deps.paintSamePage(tab);
        return edited;
      }
      case 'delete-highlight': {
        const { marfa } = await ownHighlight(tab, request.id);
        await editor.inTurn(request.id, () => deleteHighlight(marfa, request.id));
        if (tab !== undefined) void deps.paintSamePage(tab);
        return null;
      }
    }
  };
  return answer as Answer;
}
