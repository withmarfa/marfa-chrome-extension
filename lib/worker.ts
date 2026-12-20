import { Editor } from './edit';
import { iconState, type IconState } from './icon';
import type { ImageDeps } from './image';
import { catalogOf, type Features } from './lookup';
import { marfaOver, type Marfa } from './marfa';
import { kindsView } from './mapping';
import type { Answers, Lookup, Request } from './messages';
import type { PageRead } from './page-read';
import { findCollections, listCollections, listTags, newCollection } from './pickers';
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
import { SignedOutError, type Session } from './session';
import { loadSettings, type SyncArea } from './settings';
import { typeCatalog } from './types';
import { loadTypesUsed, rememberType } from './types-used';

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
  /** What each Marfa can do, shared with the tab lookups. */
  features: Features;
}

/** The owner's Marfa, while connected. */
export async function marfaOf(session: WorkerSession): Promise<Marfa> {
  const status = await session.status();
  if (status.state !== 'connected') throw new SignedOutError(status.state === 'lapsed');
  return marfaOver(status.origin, (use) => session.withMarfa(use));
}

async function contextOf(marfa: Marfa, sync: SyncArea, features: Features): Promise<SaveContext> {
  const [settings, catalog, typesUsed] = await Promise.all([
    loadSettings(sync),
    catalogOf(marfa),
    loadTypesUsed(sync),
  ]);
  return { settings, catalog, typesUsed, features };
}

/** Whether the page at `address` is saved, for the toolbar icon. */
export async function iconFor(
  session: WorkerSession,
  deps: Pick<WorkerDeps, 'sync' | 'features'>,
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
    {
      settings,
      typesUsed,
      features: deps.features,
    },
  );
  return iconState(found);
}

/**
 * What the service worker answers each request from the extension's pages. Every write to Marfa happens here, so a
 * write the popup started finishes after the popup closes.
 */
export function answerer(session: WorkerSession, deps: WorkerDeps) {
  const editor = new Editor();
  return async (request: Request): Promise<Answers[Request['kind']]> => {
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
        const settings = await loadSettings(deps.sync);
        const { data } = await session.withMarfa((marfa) => marfa.GET('/types'));
        if (data === undefined) throw new Error('Marfa did not list its types.');
        const catalog = typeCatalog(data.data);
        const named = [...new Set(Object.values(settings.kinds).map((kind) => kind.collection))];
        const ids = named.filter((id) => id !== null);
        const collections = new Set<string>();
        if (ids.length > 0) {
          const found = await session.withMarfa((marfa) =>
            marfa.POST('/items/bulk-get', { body: { ids } }),
          );
          if (found.data === undefined) throw new Error('Marfa did not read the collections.');
          for (const item of found.data.data) {
            if (catalog.get(item.type)?.container === true) collections.add(item.id);
          }
        }
        const status = await session.status();
        const scope = status.state === 'none' ? '' : status.scope;
        return kindsView(settings, catalog, collections, scope);
      }
      case 'page-values':
        return deps.readPage(request.tabId);
      case 'lookup': {
        const marfa = await marfaOf(session);
        const context = await contextOf(marfa, deps.sync, deps.features);
        const found = await findPage(marfa, request.page, context);
        await deps.showIcon(request.tabId, request.page.address, iconState(found));
        if (found.state === 'ready') return found;
        const page = await readSaved(marfa, found.item.id, context.settings, context.catalog);
        return { state: found.state, page } satisfies Lookup;
      }
      case 'save-page': {
        const marfa = await marfaOf(session);
        const saved = await savePage(
          marfa,
          request.page,
          request.draft,
          await contextOf(marfa, deps.sync, deps.features),
        );
        if (!saved.existing) await rememberType(deps.sync, saved.page.type).catch(() => undefined);
        await deps.showIcon(request.tabId, request.page.address, 'saved');
        return saved;
      }
      case 'edit-page': {
        const marfa = await marfaOf(session);
        const settings = await loadSettings(deps.sync);
        const edited = await editor.edit(marfa, request.edit, {
          kinds: settings.kinds,
          catalog: () => catalogOf(marfa),
        });
        if (request.edit.change.field === 'article') {
          await rememberType(deps.sync, edited.type).catch(() => undefined);
        }
        return edited;
      }
      case 'bin': {
        const binned = await binPage(await marfaOf(session), request.id);
        await deps.showIcon(request.tabId, request.address, 'ready');
        return binned;
      }
      case 'restore': {
        const restored = await restoreItems(await marfaOf(session), request.ids);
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
        const context = await contextOf(marfa, deps.sync, deps.features);
        return saveLink(marfa, request.link, request.page, context, request.id);
      }
      case 'save-image': {
        const marfa = await marfaOf(session);
        const context = await contextOf(marfa, deps.sync, deps.features);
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
}
