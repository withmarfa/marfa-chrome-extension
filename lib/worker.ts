import { pageOf } from './draft';
import { Editor } from './edit';
import { iconState, type IconState } from './icon';
import type { ImageDeps } from './image';
import { catalogOf, type Features } from './lookup';
import { marfaOver, type Marfa } from './marfa';
import { kindsView, withType, type KindView } from './mapping';
import type { Answer, Answers, Lookup, Request } from './messages';
import type { PageRead } from './page-read';
import { pagePicture } from './picture';
import {
  findCollections,
  knownCollections,
  listCollections,
  listTags,
  newCollection,
} from './pickers';
import {
  binPage,
  findPage,
  readSaved,
  restoreItems,
  saveImage,
  saveLink,
  savePage,
  type SaveContext,
} from './save';
import { Serial } from './serial';
import { SignedOutError, type Session } from './session';
import { loadSettings, saveKind, typeIsLocked, type Settings, type SyncArea } from './settings';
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
  readPage: (tabId: number) => Promise<PageRead>;
  /** Sets the tab's toolbar icon and remembers it for the address. */
  showIcon: (tabId: number, address: string, state: IconState) => Promise<void>;
  /** The ways to get an image's bytes from the tab it is in. */
  image: (tabId: number) => ImageDeps;
  /** What each Marfa can do and the types it doesn't have, shared with the tab lookups. */
  features: Features;
  unknownTypes: UnknownTypes;
  written: WrittenText;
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
  const answer = async (request: Request): Promise<Answers[Request['kind']]> => {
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
        return deps.readPage(request.tabId);
      case 'page-picture':
        return pagePicture(request.page, deps.image(request.tabId));
      case 'lookup': {
        const marfa = await marfaOf(session);
        const context = await contextOf(marfa, deps);
        const found = await findPage(marfa, request.page, context);
        await deps.showIcon(request.tabId, request.page.address, iconState(found));
        if (found.state === 'ready') return found;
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
          return savePage(marfa, request.page, draft, context, editor);
        });
        if (!saved.existing) await rememberType(deps.sync, saved.page.type).catch(() => undefined);
        const binned = saved.page.state === 'trashed';
        await deps.showIcon(request.tabId, request.page.address, binned ? 'ready' : 'saved');
        return saved;
      }
      case 'edit-page': {
        // The edit joins the item's turn before any await, as the popup sends each change without waiting.
        const marfa = handled(marfaOf(session));
        const context = handled(
          loadSettings(deps.sync).then((settings) => ({
            kinds: settings.kinds,
            catalog: async () => catalogOf(await marfa),
            written: deps.written,
          })),
        );
        const edited = await editor.edit(marfa, request.edit, context);
        if (request.edit.change.field === 'article') {
          await rememberType(deps.sync, edited.type).catch(() => undefined);
        }
        return edited;
      }
      case 'bin': {
        const marfa = handled(marfaOf(session));
        const binned = await editor.inTurn(request.id, async () =>
          binPage(await marfa, request.id),
        );
        await deps.showIcon(request.tabId, request.address, 'ready');
        return binned;
      }
      case 'restore': {
        const marfa = handled(marfaOf(session));
        const [page = ''] = request.ids;
        const restored = await editor.inTurn(page, async () =>
          restoreItems(await marfa, request.ids),
        );
        await deps.showIcon(request.tabId, request.address, 'saved');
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
    }
  };
  return answer as Answer;
}
