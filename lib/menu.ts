import type { FromPage } from './save';
import { kindKey, type Settings } from './settings';
import type { Kind } from './sources';

/** The `contextMenus` contexts the extension's items use. */
export type Context =
  'page' | 'frame' | 'selection' | 'link' | 'editable' | 'image' | 'video' | 'audio';

export interface MenuItem {
  id: string;
  title: string;
  contexts: [Context, ...Context[]];
  parentId?: string;
  documentUrlPatterns: string[];
  targetUrlPatterns?: string[];
}

export const MENU_ID = 'marfa-for-chrome';
// The scheme `*` matches http and https only; spelled out, the schemes read as an address to the bundle check.
const WEB = ['*://*/*'];

/**
 * Chrome matches `page` only where no other context applies, so Save Page names every context of a page the owner
 * can right-click.
 */
const ANYWHERE: [Context, ...Context[]] = [
  'page',
  'frame',
  'selection',
  'link',
  'editable',
  'image',
  'video',
  'audio',
];

type EntryId = 'highlight' | 'save-link' | 'save-image' | 'save-page';

interface Entry {
  id: EntryId;
  title: string;
  kind: Kind;
  contexts: [Context, ...Context[]];
  targetUrlPatterns?: string[];
}

/** The submenu's items, in the order Chrome shows them. */
const ENTRIES: readonly Entry[] = [
  { id: 'highlight', title: 'Highlight', kind: 'highlight', contexts: ['selection'] },
  { id: 'save-link', title: 'Save Link', kind: 'link', contexts: ['link'], targetUrlPatterns: WEB },
  { id: 'save-image', title: 'Save Image', kind: 'image', contexts: ['image'] },
  { id: 'save-page', title: 'Save Page', kind: 'page', contexts: ANYWHERE },
];

/** The items for these settings: each only where it fits, and only for a kind that is on. */
export function menuItems(settings: Settings): MenuItem[] {
  const shown = ENTRIES.filter(
    (entry) => entry.kind === 'page' || settings.kinds[entry.kind].enabled,
  );
  const [first = 'page', ...rest] = [...new Set(shown.flatMap((entry) => entry.contexts))];
  const parent: MenuItem = {
    id: MENU_ID,
    title: 'Marfa for Chrome',
    contexts: [first, ...rest],
    documentUrlPatterns: WEB,
  };
  return [
    parent,
    ...shown.map(({ id, title, contexts, targetUrlPatterns }) => ({
      id,
      title,
      contexts,
      parentId: MENU_ID,
      documentUrlPatterns: WEB,
      ...(targetUrlPatterns === undefined ? {} : { targetUrlPatterns }),
    })),
  ];
}

const KEYS = new Set(ENTRIES.map((entry) => kindKey(entry.kind)));

/** Whether a change to these `storage.sync` keys can change the menu. */
export function menuChanged(keys: string[]): boolean {
  return keys.some((key) => KEYS.has(key));
}

/** `chrome.contextMenus`, as far as the menu uses it. */
export interface MenuApi {
  removeAll: () => Promise<void>;
  create: (item: MenuItem) => Promise<void>;
}

export class Menu {
  private building: Promise<void> = Promise.resolve();

  constructor(
    private readonly api: MenuApi,
    private readonly settings: () => Promise<Settings>,
  ) {}

  /**
   * Chrome keeps the items across worker restarts and refuses an ID it holds already, so each build starts from
   * none. Builds run one at a time: two at once would interleave their removals and creations.
   */
  build(): Promise<void> {
    const next = this.building.then(async () => {
      const items = menuItems(await this.settings());
      await this.api.removeAll();
      for (const item of items) await this.api.create(item);
    });
    this.building = next.catch(() => undefined);
    return next;
  }
}

/** What a click on one of the items asks for, read from what Chrome passes `contextMenus.onClicked`. */
export type MenuClick =
  | { kind: 'page' | 'highlight'; tabId: number; frameId: number; address: string }
  | {
      kind: 'link';
      tabId: number;
      frameId: number;
      address: string;
      selection: string | null;
      page: FromPage;
    }
  | { kind: 'image'; tabId: number; frameId: number; address: string; page: FromPage };

export interface ClickInfo {
  menuItemId: string | number;
  frameId?: number;
  pageUrl?: string;
  linkUrl?: string;
  srcUrl?: string;
  selectionText?: string;
}

export interface ClickTab {
  id?: number;
  url?: string;
  title?: string;
}

/** What ⌃⇧H asks for: a highlight of the selection in the active tab's top frame. */
export function highlightCommand(tab: ClickTab | undefined): MenuClick | null {
  return menuClick({ menuItemId: 'highlight', frameId: 0 }, tab);
}

export function menuClick(info: ClickInfo, tab: ClickTab | undefined): MenuClick | null {
  const tabId = tab?.id;
  if (tabId === undefined || tabId < 0) return null;
  const frameId = info.frameId ?? 0;
  const address = info.pageUrl ?? tab?.url ?? '';
  const page: FromPage = { address, title: tab?.title || null };
  switch (info.menuItemId) {
    case 'save-page':
      return address === '' ? null : { kind: 'page', tabId, frameId, address };
    case 'highlight':
      return address === '' ? null : { kind: 'highlight', tabId, frameId, address };
    case 'save-link':
      if (!info.linkUrl) return null;
      return {
        kind: 'link',
        tabId,
        frameId,
        address: info.linkUrl,
        selection: info.selectionText ?? null,
        page,
      };
    case 'save-image':
      return info.srcUrl ? { kind: 'image', tabId, frameId, address: info.srcUrl, page } : null;
    default:
      return null;
  }
}
