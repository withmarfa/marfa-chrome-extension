import { browser } from 'wxt/browser';
import { disconnectedNote, initialOf } from '../../lib/account';
import { shownAddress } from '../../lib/address';
import { sameConnection, signIn, wordsAfter, type Outcome } from '../../lib/connect-flow';
import { find } from '../../lib/dom';
import { glyph, typeGlyph } from '../../lib/glyphs';
import { Later } from '../../lib/later';
import type { KindView } from '../../lib/mapping';
import { ask, AskError } from '../../lib/messages';
import { ALL_SITES, pageDeps, removeAllSites } from '../../lib/page-deps';
import type { Collection, TagCount } from '../../lib/pickers';
import type { Status } from '../../lib/session';
import {
  COLORS,
  loadSettings,
  saveHighlights,
  saveKind,
  type Color,
  type KindSettings,
  type Settings,
} from '../../lib/settings';
import {
  allowProblem,
  hashOf,
  hasSwitch,
  holdsTyping,
  itemSubtitle,
  KIND_NAMES,
  kindWarning,
  routeOf,
  saveProblem,
  shortcutRows,
  TIER_LABELS,
  tierBadge,
  viewsNote,
} from '../../lib/settings-view';
import { KINDS, type Kind } from '../../lib/sources';
import { el, tinted, toggle } from './build';
import { kindPage } from './kind-page';

const sync = browser.storage.sync;
const listPage = find(document, '[data-list]', HTMLElement);
const kindPageRoot = find(document, '[data-kind-page]', HTMLElement);
const kindBody = find(document, '[data-kind-body]', HTMLElement);
const kindNote = find(document, '[data-kind-note]', HTMLElement);
const signed = find(document, '[data-signed]', HTMLElement);
const addressRow = find(document, '[data-address-row]', HTMLElement);
const unsigned = find(document, '[data-unsigned]', HTMLElement);
const note = find(document, '[data-note]', HTMLElement);
const itemsNote = find(document, '[data-items-note]', HTMLElement);
const button = (action: string) => find(document, `[data-action="${action}"]`, HTMLButtonElement);

let status: Status = { state: 'none', lastAddress: null };
let settings: Settings | null = null;
let views: Record<Kind, KindView> | null = null;
let viewsProblem: string | null = null;
let collections: Collection[] | null = null;
let tags: TagCount[] = [];
let allSites = false;
/** Where the connected Marfa said it signs in, for the next click to ask Chrome for, and the line that says so. */
let moved: {
  to: Extract<Outcome, { kind: 'needs-access' }>;
  line: HTMLElement;
  button: string;
} | null = null;
const showAll = new Set<Kind>();
let listScroll = 0;

// Typing writes once it pauses, well under the 120 writes a minute Chrome allows `storage.sync`.
const writers = Object.fromEntries(
  KINDS.map((kind) => [
    kind,
    new Later<KindSettings>(
      (value) => saveKind(sync, kind, value),
      500,
      (error: unknown) => {
        kindNote.textContent = saveProblem(error);
        void refresh();
      },
    ),
  ]),
) as Record<Kind, Later<KindSettings>>;

function flushAll(): Promise<unknown> {
  return Promise.all(KINDS.map((kind) => writers[kind].flush()));
}

function stored(kind: Kind): KindSettings {
  if (settings === null) throw new Error('Settings are read before any page draws.');
  return settings.kinds[kind];
}

function change(kind: Kind, next: KindSettings, typed = false): void {
  if (settings === null) return;
  settings = { ...settings, kinds: { ...settings.kinds, [kind]: next } };
  kindNote.textContent = '';
  writers[kind].set(next);
  if (!typed) void writers[kind].flush();
}

// ---- Account

function renderAccount(): void {
  signed.hidden = status.state === 'none';
  addressRow.hidden = status.state === 'none';
  unsigned.hidden = status.state !== 'none';
  if (status.state === 'none') return;
  const host = shownAddress(status.origin);
  find(signed, '[data-username]', HTMLElement).textContent = status.username ?? host;
  find(signed, '[data-host]', HTMLElement).textContent =
    status.state === 'lapsed' ? `${host}, signed out` : host;
  find(signed, '[data-initial]', HTMLElement).textContent = initialOf(status.username ?? host);
  button('again').hidden = status.state !== 'lapsed';
}

async function renderAllSites(): Promise<void> {
  allSites = await browser.permissions.contains(ALL_SITES);
  find(document, '[data-all-sites]', HTMLElement).replaceChildren(
    toggle(allSites, 'Access to all sites', (on) => {
      // Chrome asks only while the click lasts, so nothing is awaited before the request.
      const asked = on
        ? browser.permissions.request(ALL_SITES)
        : removeAllSites(status.state === 'none' ? null : status.origin);
      void asked.then(renderAllSites, renderAllSites);
    }),
  );
}

button('disconnect').addEventListener('click', (event) => {
  const control = event.currentTarget as HTMLButtonElement;
  control.disabled = true;
  void (async () => {
    try {
      const before = await ask({ kind: 'status' });
      const { confirmed } = await ask({ kind: 'disconnect' });
      if (before.state !== 'none') await pageDeps.removeAccess(before.origin);
      note.textContent = disconnectedNote(confirmed);
    } finally {
      control.disabled = false;
      await refresh();
    }
  })();
});

button('change-address').addEventListener('click', (event) => {
  const control = event.currentTarget as HTMLButtonElement;
  control.disabled = true;
  note.textContent = '';
  void (async () => {
    try {
      const before = await ask({ kind: 'status' });
      const { confirmed } = await ask({ kind: 'change-address' });
      if (before.state !== 'none') await pageDeps.removeAccess(before.origin);
      if (!confirmed) note.textContent = disconnectedNote(false);
      await browser.tabs.create({ url: browser.runtime.getURL('/connect.html') });
    } finally {
      control.disabled = false;
      await refresh();
    }
  })();
});

async function settle(outcome: Outcome, line: HTMLElement, button: string): Promise<void> {
  // `status` can be behind the connection the worker has just signed in for.
  connectionIs(await ask({ kind: 'status' }));
  moved = outcome.kind === 'needs-access' ? { to: outcome, line, button } : null;
  if (outcome.kind !== 'connected') line.textContent = wordsAfter(outcome, button, status);
}

function connectionIs(now: Status): void {
  if (moved !== null) {
    const { to, line, button } = moved;
    const same = sameConnection(status, now);
    if (line.textContent === wordsAfter(to, button, status)) {
      line.textContent = same ? wordsAfter(to, button, now) : '';
    }
    if (!same) moved = null;
  }
  status = now;
}

button('again').addEventListener('click', (event) => {
  const control = event.currentTarget as HTMLButtonElement;
  control.disabled = true;
  note.textContent = '';
  void (async () => {
    try {
      const outcome = await signIn({ purpose: 'again', origin: moved?.to.origin }, pageDeps);
      await settle(outcome, note, 'Sign In Again');
    } finally {
      control.disabled = false;
      await refresh();
    }
  })();
});

button('connect').addEventListener('click', () => {
  void browser.tabs.create({ url: browser.runtime.getURL('/connect.html') });
});

// ---- Items

function itemRow(kind: Kind): HTMLLIElement {
  const view = views?.[kind] ?? null;
  const kindSettings = stored(kind);
  const ctl = el('span', { class: 'ctl' });
  const warning = view === null ? null : kindWarning(kind, view);
  if (warning !== null) {
    const icon = glyph('warning', 13);
    icon.classList.add('warn');
    icon.setAttribute('role', 'img');
    icon.setAttribute('aria-label', warning);
    icon.title = warning;
    ctl.append(icon);
  }
  const tier = tierBadge(kind, view?.tier ?? kindSettings.tier);
  if (tier === 'page') ctl.append(el('span', { class: 't2' }, TIER_LABELS.page));
  else if (tier !== null) {
    ctl.append(el('span', { class: `tier ${tier}` }, TIER_LABELS[tier]));
  }
  if (hasSwitch(kind)) {
    ctl.append(
      toggle(kindSettings.enabled, KIND_NAMES[kind], (on) => {
        change(kind, { ...stored(kind), enabled: on });
      }),
    );
  } else if (kind === 'page') {
    ctl.append(el('span', { class: 'spacer' }));
  }
  const subtitle = itemSubtitle(kind, view);
  const link = el(
    'a',
    { class: 'col grow cover', href: hashOf(kind) },
    el('span', { class: 'cut' }, KIND_NAMES[kind]),
    subtitle === null ? null : el('span', { class: 'd cut' }, subtitle),
  );
  link.addEventListener('click', (event) => {
    event.preventDefault();
    listScroll = window.scrollY;
    history.pushState({ fromList: true }, '', hashOf(kind));
    render();
  });
  const go = glyph('forward', 10);
  go.classList.add('go');
  return el(
    'li',
    { class: kind === 'article' ? 'srow item nested' : 'srow item' },
    el('span', { class: 'lead' }, tinted(...typeGlyph(view?.type?.icon ?? null), 16)),
    link,
    ctl,
    go,
  );
}

function renderItems(): void {
  find(document, '[data-items]', HTMLElement).replaceChildren(...KINDS.map(itemRow));
  itemsNote.textContent = viewsProblem ?? '';
}

// ---- Highlights

const COLOR_NAMES: Record<Color, string> = {
  yellow: 'Yellow',
  blue: 'Blue',
  green: 'Green',
  pink: 'Pink',
  orange: 'Orange',
  purple: 'Purple',
};

function changeHighlights(next: Settings['highlights']): void {
  if (settings === null) return;
  settings = { ...settings, highlights: next };
  renderHighlights();
  void saveHighlights(sync, next).catch((error: unknown) => {
    note.textContent = saveProblem(error);
  });
}

function renderHighlights(): void {
  if (settings === null) return;
  const options = settings.highlights;
  for (const key of ['showOnPages', 'showBarOnSelection'] as const) {
    const label = key === 'showOnPages' ? 'show-on-pages' : 'show-bar';
    const control = toggle(options[key], '', (on) => {
      changeHighlights({ ...options, [key]: on });
    });
    control.removeAttribute('aria-label');
    control.setAttribute('aria-labelledby', label);
    find(document, `[data-highlight="${key}"]`, HTMLElement).replaceChildren(control);
  }
  find(document, '[data-colors]', HTMLElement).replaceChildren(
    ...COLORS.map((color) => {
      const chosen = options.defaultColor === color;
      const radio = el('button', {
        type: 'button',
        class: `color c-${color}`,
        role: 'radio',
        'aria-checked': String(chosen),
        'aria-label': COLOR_NAMES[color],
        tabindex: chosen ? '0' : '-1',
      });
      radio.addEventListener('click', () => {
        changeHighlights({ ...options, defaultColor: color });
      });
      radio.addEventListener('keydown', (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (step === undefined) return;
        event.preventDefault();
        const next = COLORS[(COLORS.indexOf(color) + step + COLORS.length) % COLORS.length];
        if (next !== undefined) changeHighlights({ ...options, defaultColor: next });
        document.querySelector<HTMLElement>(`.color.c-${next ?? color}`)?.focus();
      });
      return radio;
    }),
  );
}

// ---- Shortcuts

async function renderShortcuts(): Promise<void> {
  const rows = shortcutRows(await browser.commands.getAll());
  find(document, '[data-shortcuts]', HTMLElement).replaceChildren(
    ...rows.map((shortcut) =>
      el(
        'li',
        { class: 'srow' },
        el('span', { class: 'col grow' }, el('span', { class: 'cut' }, shortcut.label)),
        el(
          'span',
          { class: 'ctl' },
          shortcut.keys === null
            ? el('span', { class: 't2' }, 'Not set')
            : el('kbd', { class: 'keycap' }, shortcut.keys),
        ),
      ),
    ),
  );
}

find(document, '[data-external]', HTMLElement).replaceWith(glyph('external', 11));
button('shortcuts').addEventListener('click', () => {
  void browser.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

// ---- A kind's page

async function loadPickers(): Promise<void> {
  if (collections !== null || status.state !== 'connected') return;
  const [found, counted] = await Promise.allSettled([
    ask({ kind: 'collections' }),
    ask({ kind: 'tags' }),
  ]);
  collections = found.status === 'fulfilled' ? found.value : [];
  tags = counted.status === 'fulfilled' ? counted.value : [];
  render();
}

function renderKind(kind: Kind): void {
  find(document, '[data-kind-name]', HTMLElement).textContent = KIND_NAMES[kind];
  const view = views?.[kind];
  if (view === undefined) {
    kindBody.replaceChildren(el('p', { class: 'cap2' }, viewsProblem ?? ''));
    return;
  }
  kindBody.replaceChildren(
    ...kindPage({
      kind,
      view,
      stored: () => stored(kind),
      collections,
      tags,
      showAll: showAll.has(kind),
      change: (next, typed) => {
        change(kind, next, typed);
      },
      setType: (type) => {
        void (async () => {
          await writers[kind].flush();
          try {
            views = await ask({ kind: 'set-type', of: kind, type });
            settings = await loadSettings(sync);
          } catch (error) {
            kindNote.textContent = saveProblem(error);
          }
          render();
        })();
      },
      allow: (type, control) => {
        control.disabled = true;
        kindNote.textContent = '';
        void (async () => {
          try {
            // Chrome asks for an address only during the click, so nothing is awaited before `signIn`.
            const [outcome] = await Promise.all([
              signIn({ purpose: 'more', types: [type], origin: moved?.to.origin }, pageDeps),
              flushAll(),
            ]);
            await settle(outcome, kindNote, 'Allow in Marfa');
          } catch (error) {
            kindNote.textContent = allowProblem(error);
          } finally {
            control.disabled = false;
            await refresh();
          }
        })();
      },
      toggleShowAll: () => {
        if (showAll.has(kind)) showAll.delete(kind);
        else showAll.add(kind);
        render();
      },
    }),
  );
}

find(kindPageRoot, '[data-action="back"]', HTMLButtonElement).append(glyph('back', 14));
button('back').addEventListener('click', () => {
  if ((history.state as { fromList?: boolean } | null)?.fromList === true) {
    history.back();
    return;
  }
  history.replaceState(null, '', location.pathname);
  render();
});

// ---- Drawing and reading

let stale = false;

function typing(): boolean {
  const active = document.activeElement;
  return (
    kindPageRoot.contains(active) &&
    (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) &&
    holdsTyping(active.dataset.key, active.value)
  );
}

/** Draws the page from what it knows. A field being typed in is left alone until it loses focus. */
function render(): void {
  if (settings === null) return;
  if (typing()) {
    stale = true;
    return;
  }
  stale = false;
  const kind = routeOf(location.hash);
  const wasList = !listPage.hidden;
  listPage.hidden = kind !== null;
  kindPageRoot.hidden = kind === null;
  const focused = (document.activeElement as HTMLElement | null)?.dataset.key;
  if (kind === null) {
    renderAccount();
    renderItems();
    renderHighlights();
    if (!wasList) window.scrollTo(0, listScroll);
  } else {
    renderKind(kind);
    if (wasList) window.scrollTo(0, 0);
    void loadPickers();
  }
  if (focused !== undefined) {
    document.querySelector<HTMLElement>(`[data-key="${focused}"]`)?.focus();
  }
}

// The kinds read while typing predate the typed text, so it is written before they are read again.
kindPageRoot.addEventListener('focusout', () => {
  setTimeout(() => {
    if (stale && !typing()) void flushAll().then(refresh);
  }, 0);
});

async function readViews(): Promise<void> {
  try {
    views = await ask({ kind: 'kinds' });
    viewsProblem = null;
  } catch (error) {
    views = null;
    viewsProblem = viewsNote(
      status.state,
      error instanceof AskError && !error.signedOut ? error.problem : null,
    );
  }
}

let refreshing: Promise<void> | null = null;
let asked = 0;

/** Reads the connection, the settings and the kinds again, keeping changes not yet written. */
function refresh(): Promise<void> {
  asked += 1;
  if (refreshing !== null) return refreshing;
  refreshing = (async () => {
    try {
      let seen: number;
      do {
        seen = asked;
        connectionIs(await ask({ kind: 'status' }));
        const latest = await loadSettings(sync);
        const kinds = { ...latest.kinds };
        for (const kind of KINDS) {
          if (writers[kind].pending && settings !== null) kinds[kind] = settings.kinds[kind];
        }
        settings = { ...latest, kinds };
        await readViews();
      } while (seen !== asked);
      render();
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

let soon: number | null = null;

function refreshSoon(): void {
  if (soon !== null) clearTimeout(soon);
  soon = window.setTimeout(() => {
    soon = null;
    void refresh();
  }, 150);
}

window.addEventListener('popstate', render);
window.addEventListener('hashchange', render);
window.addEventListener('pagehide', () => void flushAll());
window.addEventListener('focus', () => void renderShortcuts());
browser.permissions.onAdded.addListener(() => void renderAllSites());
browser.permissions.onRemoved.addListener(() => void renderAllSites());
browser.storage.local.onChanged.addListener((changes) => {
  if ('connection' in changes) refreshSoon();
});
browser.storage.sync.onChanged.addListener(refreshSoon);

void refresh();
void renderAllSites();
void renderShortcuts();
