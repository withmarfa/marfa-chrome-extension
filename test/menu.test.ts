import { describe, expect, it, vi } from 'vitest';
import {
  highlightCommand,
  Menu,
  MENU_ID,
  menuChanged,
  menuClick,
  menuItems,
  type MenuItem,
} from '../lib/menu';
import { DEFAULT_HIGHLIGHTS, defaultKind, type Settings } from '../lib/settings';
import { KINDS, type Kind } from '../lib/sources';

function settings(off: Kind[] = []): Settings {
  const kinds = Object.fromEntries(
    KINDS.map((kind) => [kind, { ...defaultKind(kind), enabled: !off.includes(kind) }]),
  ) as Settings['kinds'];
  return { kinds, articleText: false, highlights: DEFAULT_HIGHLIGHTS };
}

const ids = (items: MenuItem[]) => items.map((item) => item.id);
const WEB = ['*://*/*'];

describe('the menu’s items', () => {
  it('holds Highlight, Save Link, Save Image and Save Page under Marfa for Chrome, in that order', () => {
    const items = menuItems(settings());
    expect(ids(items)).toEqual([MENU_ID, 'highlight', 'save-link', 'save-image', 'save-page']);
    expect(items.map((item) => item.title)).toEqual([
      'Marfa for Chrome',
      'Highlight',
      'Save Link',
      'Save Image',
      'Save Page',
    ]);
    expect(items.slice(1).every((item) => item.parentId === MENU_ID)).toBe(true);
    expect(items[0]?.parentId).toBeUndefined();
  });

  it('offers each item only where it fits, and the page wherever the owner clicks on it', () => {
    const [parent, highlight, link, image, page] = menuItems(settings());
    expect(highlight?.contexts).toEqual(['selection']);
    expect(link?.contexts).toEqual(['link']);
    expect(link?.targetUrlPatterns).toEqual(WEB);
    expect(image?.contexts).toEqual(['image']);
    expect(image?.targetUrlPatterns).toBeUndefined();
    expect(page?.contexts).toEqual([
      'page',
      'frame',
      'selection',
      'link',
      'editable',
      'image',
      'video',
      'audio',
    ]);
    expect(new Set(parent?.contexts)).toEqual(new Set(page?.contexts));
    expect(
      menuItems(settings()).every((item) => item.documentUrlPatterns.join() === WEB.join()),
    ).toBe(true);
  });

  it('loses the item of a kind that is off, and keeps Save Page, which has no switch', () => {
    expect(ids(menuItems(settings(['highlight'])))).toEqual([
      MENU_ID,
      'save-link',
      'save-image',
      'save-page',
    ]);
    expect(ids(menuItems(settings(['link'])))).toEqual([
      MENU_ID,
      'highlight',
      'save-image',
      'save-page',
    ]);
    expect(ids(menuItems(settings(['highlight', 'link', 'image', 'page'])))).toEqual([
      MENU_ID,
      'save-page',
    ]);
  });

  it('is rebuilt only for a change to a kind it shows', () => {
    expect(menuChanged(['kind.link'])).toBe(true);
    expect(menuChanged(['kind.image', 'articleText'])).toBe(true);
    expect(menuChanged(['kind.page'])).toBe(true);
    expect(menuChanged(['kind.highlight'])).toBe(true);
    expect(menuChanged(['articleText', 'highlights', 'kind.article', 'typesUsed'])).toBe(false);
  });
});

describe('building the menu', () => {
  function api() {
    const held = new Map<string, MenuItem>();
    const log: string[] = [];
    return {
      held,
      log,
      removeAll: vi.fn(async () => {
        await Promise.resolve();
        log.push('removeAll');
        held.clear();
      }),
      create: vi.fn(async (item: MenuItem) => {
        await Promise.resolve();
        if (held.has(item.id)) throw new Error(`Cannot create item with duplicate id ${item.id}`);
        log.push(item.id);
        held.set(item.id, item);
      }),
    };
  }

  it('removes what Chrome holds before it creates, so a restart never meets an ID twice', async () => {
    const chrome = api();
    chrome.held.set('save-link', menuItems(settings())[2] as MenuItem);
    await new Menu(chrome, () => Promise.resolve(settings())).build();
    expect(chrome.log).toEqual([
      'removeAll',
      MENU_ID,
      'highlight',
      'save-link',
      'save-image',
      'save-page',
    ]);
  });

  it('runs one build at a time, each from the settings as they are then', async () => {
    const chrome = api();
    let current = settings();
    const menu = new Menu(chrome, () => Promise.resolve(current));
    const first = menu.build();
    current = settings(['highlight', 'image']);
    const second = menu.build();
    await Promise.all([first, second]);
    expect([...chrome.held.keys()]).toEqual([MENU_ID, 'save-link', 'save-page']);
  });

  it('builds again after a build fails', async () => {
    const chrome = api();
    chrome.create.mockRejectedValueOnce(new Error('Chrome refused'));
    const menu = new Menu(chrome, () => Promise.resolve(settings()));
    await expect(menu.build()).rejects.toThrow('Chrome refused');
    await menu.build();
    expect(chrome.held.size).toBe(5);
  });
});

describe('a click on the menu', () => {
  const TAB = { id: 7, url: 'https://example.com/story#top', title: 'The story' };

  it('saves the tab’s page, in the frame the owner clicked', () => {
    expect(
      menuClick(
        { menuItemId: 'save-page', frameId: 3, pageUrl: 'https://example.com/story#top' },
        TAB,
      ),
    ).toEqual({ kind: 'page', tabId: 7, frameId: 3, address: 'https://example.com/story#top' });
  });

  it('highlights the selection on the tab’s page, as ⌃⇧H does in the top frame', () => {
    expect(
      menuClick({ menuItemId: 'highlight', frameId: 3, pageUrl: 'https://example.com/story' }, TAB),
    ).toEqual({ kind: 'highlight', tabId: 7, frameId: 3, address: 'https://example.com/story' });
    expect(highlightCommand(TAB)).toEqual({
      kind: 'highlight',
      tabId: 7,
      frameId: 0,
      address: 'https://example.com/story#top',
    });
    expect(highlightCommand(undefined)).toBeNull();
    expect(highlightCommand({ id: 7 })).toBeNull();
  });

  it('saves a link with the page it is on and any selected text', () => {
    expect(
      menuClick(
        {
          menuItemId: 'save-link',
          pageUrl: 'https://example.com/story',
          linkUrl: 'https://example.org/next',
          selectionText: 'Next story',
        },
        TAB,
      ),
    ).toEqual({
      kind: 'link',
      tabId: 7,
      frameId: 0,
      address: 'https://example.org/next',
      selection: 'Next story',
      page: { address: 'https://example.com/story', title: 'The story' },
    });
  });

  it('saves an image by its source', () => {
    expect(
      menuClick(
        { menuItemId: 'save-image', srcUrl: 'data:image/png;base64,AA==', frameId: 0 },
        { id: 7 },
      ),
    ).toEqual({
      kind: 'image',
      tabId: 7,
      frameId: 0,
      address: 'data:image/png;base64,AA==',
      page: { address: '', title: null },
    });
  });

  it.each([
    ['an item it does not know', { menuItemId: MENU_ID }, TAB],
    ['no tab', { menuItemId: 'save-page' }, undefined],
    ['a tab with no ID', { menuItemId: 'save-page' }, { url: TAB.url }],
    ['a link with no address', { menuItemId: 'save-link' }, TAB],
    ['an image with no source', { menuItemId: 'save-image' }, TAB],
    ['a page with no address', { menuItemId: 'save-page' }, { id: 7 }],
  ])('does nothing for %s', (_, info, tab) => {
    expect(menuClick(info, tab)).toBeNull();
  });
});
