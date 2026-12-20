import { kindsView } from './mapping';
import type { Answers, Request } from './messages';
import type { PageRead } from './page-read';
import type { Session } from './session';
import { loadSettings, type SyncArea } from './settings';
import { typeCatalog } from './types';

export type WorkerSession = Pick<
  Session,
  'status' | 'begin' | 'finish' | 'loadUsername' | 'disconnect' | 'withMarfa'
>;

export interface WorkerDeps {
  sync: SyncArea;
  readPage: (tabId: number) => Promise<PageRead>;
}

/** What the service worker answers each request from the extension's pages. */
export function answerer(session: WorkerSession, deps: WorkerDeps) {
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
    }
  };
}
