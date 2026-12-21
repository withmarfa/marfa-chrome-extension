import { browser, type Browser } from 'wxt/browser';
import { closeAfterSave } from '../../lib/auto-close';
import { find } from '../../lib/dom';
import {
  afterSave,
  Drafts,
  highlightAgain,
  knownCollection,
  newDraft,
  opensOn,
  readyDraft,
  samePage,
  toSend,
  type Fields,
  type PopupDraft,
} from '../../lib/draft';
import type { Change, Edited } from '../../lib/edit';
import { binnedView, passageOf } from '../../lib/highlight-list';
import type { Highlight } from '../../lib/highlights';
import { focusOf, pressesSave } from '../../lib/keys';
import { LiveEdits, type LiveItem } from '../../lib/live-edit';
import { ask } from '../../lib/messages';
import { canReadPage } from '../../lib/page-read';
import type { PageValues } from '../../lib/page-values';
import type { Picture } from '../../lib/picture';
import type { Problem } from '../../lib/problems';
import { MOST_COLLECTIONS, type Collection, type TagCount } from '../../lib/pickers';
import {
  ACTION_LABELS,
  highlightFoot,
  readRefusal,
  signedOutFoot,
  type Action,
  type Foot,
} from '../../lib/refusal';
import type { Binned, PageDraft, SavedPage } from '../../lib/save';
import { savedWhen } from '../../lib/saved-when';
import { loadSettings, saveArticleText } from '../../lib/settings';
import { suggestTags, tagChange, withTags } from '../../lib/tags';
import { uuidv7 } from '../../lib/uuid';

type Tab = Browser.tabs.Tab;

type Mode =
  | { kind: 'loading' }
  /**
   * `inBin`: the page is only in the Bin, which Restore brings back. `elsewhere`: the page was saved elsewhere since
   * the draft was made, and Save adds the draft to it.
   */
  | { kind: 'ready'; inBin: SavedPage | null; elsewhere: SavedPage | null }
  | { kind: 'saved-now' }
  | { kind: 'saved'; page: SavedPage; edits: LiveEdits }
  | { kind: 'binned'; page: SavedPage; ids: string[] };

const $ = <T extends Element>(selector: string, type: abstract new () => T) =>
  find(document, selector, type);
const button = (action: string) => $(`[data-action="${action}"]`, HTMLButtonElement);

const body = $('[data-body]', HTMLElement);
const form = $('[data-form]', HTMLElement);
const note = $('[data-note]', HTMLTextAreaElement);
const tierSelect = $('[data-tier]', HTMLSelectElement);
const articleSwitch = $('[data-article]', HTMLButtonElement);
const chips = $('[data-chips]', HTMLElement);
const tagInput = $('[data-tag-input]', HTMLInputElement);
const suggestions = $('[data-suggestions]', HTMLElement);
const picker = $('[data-picker]', HTMLElement);
const findInput = $('[data-find]', HTMLInputElement);
const pickerList = $('[data-picker-list]', HTMLElement);
const foot = $('[data-foot]', HTMLElement);
const popupBox = $('[data-popup]', HTMLElement);

const drafts = new Drafts(browser.storage.session);
const sync = browser.storage.sync;
const SHOW_SAVED_MS = 1500;
const NOTE_PAUSE_MS = 600;

let tab: Tab & { id: number; url: string };
let values: PageValues | null = null;
let mode: Mode = { kind: 'loading' };
let draft: PopupDraft;
let fields: Fields;
let collections: Collection[] = [];
let ownedTags: TagCount[] | null = null;
let busy = false;
/** The foot after a refusal, with what its button does. */
let problem: (Foot & { retry?: () => void }) | null = null;
let lastSaved = new Date();
let showSavedUntil = 0;
/** The last turn of the Article text switch that took text away from the item, which Undo puts back. */
let articleUndo: { on: boolean; removed: Record<string, unknown> } | null = null;
/** Save added the draft to the page saved elsewhere, which the foot says until the next change. */
let added = false;
/** The saved page's highlights, which the list shows under the form. */
let highlights: Highlight[] = [];
let activeSuggestion = 0;
let naming = false;

function hasArticle(): boolean {
  return values?.article.article != null;
}

function close(): void {
  window.close();
}

function openConnect(): void {
  void browser.tabs.create({ url: browser.runtime.getURL('/connect.html') }).then(close);
}

function openSettings(): void {
  void browser.runtime.openOptionsPage().then(close);
}

// The header.

function showHeader(title: string, address: string): void {
  $('[data-title]', HTMLElement).textContent = title || address;
  $('[data-site]', HTMLElement).textContent = URL.canParse(address)
    ? new URL(address).hostname.replace(/^www\./, '')
    : '';
}

async function drawPicture(picture: Picture): Promise<void> {
  const bytes = Uint8Array.from(atob(picture.base64), (character) => character.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: picture.type }));
  const canvas = $('[data-picture]', HTMLCanvasElement);
  const context = canvas.getContext('2d');
  if (context === null) return;
  const side = canvas.width;
  const scale = Math.max(side / bitmap.width, side / bitmap.height);
  const [width, height] = [bitmap.width * scale, bitmap.height * scale];
  context.drawImage(bitmap, (side - width) / 2, (side - height) / 2, width, height);
  bitmap.close();
  canvas.hidden = false;
  $('[data-no-pic]', HTMLElement).hidden = true;
}

// The form.

function collectionTitle(id: string): string {
  const listed =
    collections.find((each) => each.id === id) ??
    (draft.newCollection?.id === id ? draft.newCollection : undefined);
  if (listed === undefined) return 'Collection';
  return listed.title ?? 'Untitled Collection';
}

function renderChips(): void {
  for (const chip of chips.querySelectorAll('.chip')) chip.remove();
  const template = $('[data-chip]', HTMLTemplateElement);
  for (const tag of fields.tags) {
    const chip = template.content.cloneNode(true) as DocumentFragment;
    find(chip, '[data-chip-text]', HTMLElement).textContent = tag;
    const remove = find(chip, '.chip-x', HTMLButtonElement);
    remove.setAttribute('aria-label', `Remove ${tag}`);
    remove.addEventListener('click', () => {
      setTags(fields.tags.filter((each) => each !== tag));
    });
    chips.insertBefore(chip, tagInput);
  }
  tagInput.placeholder = fields.tags.length === 0 ? 'Add Tags' : '';
}

function renderForm(): void {
  if (note.value !== fields.note) note.value = fields.note;
  fitNote();
  tierSelect.value = fields.tier;
  $('[data-tier-label]', HTMLElement).textContent = fields.tier === 'feed' ? 'Feed' : 'Library';
  $('[data-tier-icon="library"]', HTMLElement).hidden = fields.tier === 'feed';
  $('[data-tier-icon="feed"]', HTMLElement).hidden = fields.tier !== 'feed';
  const pick = button('collection');
  pick.toggleAttribute('data-empty', fields.collection === null);
  $('[data-collection]', HTMLElement).textContent =
    fields.collection === null ? 'Add to Collection' : collectionTitle(fields.collection);
  const article = values?.article.article ?? null;
  const words = $('[data-words]', HTMLElement);
  words.hidden = article === null;
  words.textContent =
    article === null
      ? ''
      : `${article.wordCount.toLocaleString('en-US')} ${article.wordCount === 1 ? 'word' : 'words'}`;
  articleSwitch.disabled = article === null;
  articleSwitch.setAttribute('aria-checked', String(fields.articleText && article !== null));
  renderChips();
}

function fitNote(): void {
  note.style.height = 'auto';
  note.style.height = `${String(Math.max(52, note.scrollHeight))}px`;
}

// The highlights.

function renderHighlights(): void {
  const list = $('[data-highlight-list]', HTMLElement);
  list.replaceChildren(
    ...highlights.map((highlight) => {
      const entry = document.createElement('li');
      entry.className = 'highlight';
      entry.dataset.color = highlight.color;
      const words = document.createElement('div');
      const passage = document.createElement('p');
      passage.className = 'passage';
      passage.textContent = passageOf(highlight);
      words.append(passage);
      if (highlight.note !== '') {
        const shown = document.createElement('span');
        shown.className = 't-call t2';
        shown.textContent = highlight.note;
        words.append(shown);
      }
      entry.append(words);
      return entry;
    }),
  );
  $('[data-highlight-count]', HTMLElement).textContent = highlights.length.toLocaleString('en-US');
}

async function loadHighlights(pageId: string): Promise<void> {
  const listed = await ask({ kind: 'highlights', pageId }).catch(() => null);
  if (listed === null || mode.kind !== 'saved' || mode.page.id !== pageId) return;
  highlights = listed;
  renderHighlights();
  renderFoot();
}

// The foot.

function show(selector: string, visible: boolean): void {
  $(selector, HTMLElement).hidden = !visible;
}

function renderFoot(): void {
  $('[data-foot-sep]', HTMLElement).hidden = mode.kind === 'loading' && values === null;
  foot.hidden = mode.kind === 'loading' && values === null;
  body.toggleAttribute('data-binned-view', mode.kind === 'binned');
  body.toggleAttribute('data-binned-problem', mode.kind === 'binned' && problem !== null);
  show(
    '[data-highlights]',
    (mode.kind === 'saved' || mode.kind === 'binned') && highlights.length > 0,
  );
  show('[data-binned]', mode.kind === 'binned');
  const saved = mode.kind === 'saved';
  const ready = mode.kind === 'ready' || mode.kind === 'loading';
  show('[data-problem]', problem !== null);
  if (problem !== null) $('[data-problem-words]', HTMLElement).textContent = problem.words;
  const action = button('problem');
  action.hidden = problem === null;
  action.textContent = problem === null ? '' : ACTION_LABELS[problem.action];
  action.disabled = busy;
  button('bin').hidden = !saved || problem !== null;
  show('[data-in-bin]', mode.kind === 'ready' && mode.inBin !== null && problem === null);
  show('[data-elsewhere]', mode.kind === 'ready' && mode.elsewhere !== null && problem === null);
  button('restore').disabled = busy;
  const status = $('[data-status]', HTMLElement);
  status.hidden = !saved || problem !== null;
  status.textContent =
    articleUndo !== null
      ? articleUndo.on
        ? 'Article text added.'
        : 'Article text removed.'
      : Date.now() < showSavedUntil
        ? 'Saved'
        : added
          ? 'Added to the saved page.'
          : savedWhen(lastSaved, new Date());
  button('undo-article').hidden = !saved || problem !== null || articleUndo === null;
  show('[data-saved-now]', mode.kind === 'saved-now');
  const save = button('save');
  save.hidden = !ready || problem !== null;
  save.disabled = busy || mode.kind === 'loading';
  $('[data-save-label]', HTMLElement).textContent = busy ? 'Saving…' : 'Save';
}

async function showRefusal(error: unknown, retry: () => void): Promise<void> {
  const refusal = readRefusal(error);
  if (refusal.kind === 'gone') {
    toReady(null);
    return;
  }
  if (refusal.kind === 'signed-out') {
    const status = await ask({ kind: 'status' }).catch(() => null);
    problem = signedOutFoot(status?.state === 'lapsed' ? 'lapsed' : 'none');
  } else {
    problem = { ...refusal, retry };
  }
  renderFoot();
}

function act(action: Action): void {
  if (action === 'settings') openSettings();
  else if (action === 'try-again') {
    const retry = problem?.retry;
    problem = null;
    renderFoot();
    retry?.();
  } else openConnect();
}

// Modes.

function keepDraft(): void {
  if (mode.kind === 'ready') void drafts.keep(tab.id, tab.url, draft);
}

function toReady(inBin: SavedPage | null, elsewhere: SavedPage | null = null): void {
  draft = readyDraft(draft, mode.kind === 'saved' || mode.kind === 'binned' ? fields : null);
  mode = { kind: 'ready', inBin, elsewhere };
  fields = draft;
  problem = null;
  articleUndo = null;
  renderForm();
  renderFoot();
  keepDraft();
}

function toSaved(
  page: SavedPage,
  savedAt = new Date(page.savedAt),
  shown: Fields = {
    note: page.note,
    tier: page.tier,
    collection: page.collection,
    tags: [...page.tags],
    articleText: page.articleText,
  },
): void {
  const edits = new LiveEdits(page, sendEdit, edited);
  const again = mode.kind === 'saved' && mode.page.id === page.id;
  mode = { kind: 'saved', page, edits };
  if (!again) highlights = [];
  void loadHighlights(page.id);
  fields = shown;
  lastSaved = savedAt;
  problem = null;
  articleUndo = null;
  added = false;
  renderForm();
  renderFoot();
}

function sendEdit(item: LiveItem, change: Change): Promise<Edited> {
  if (values === null) return Promise.reject(new Error('The page was not read.'));
  return ask({ kind: 'edit-page', edit: { ...item, change, page: values } });
}

function edited(change: Change, answer: Edited): void {
  if (change.field === 'article') {
    const removed = answer.removed ?? {};
    const undoing = change.restore !== undefined;
    articleUndo = undoing || Object.keys(removed).length === 0 ? null : { on: change.on, removed };
  }
  if (answer.tags !== undefined && mode.kind === 'saved' && !mode.edits.waiting) {
    fields.tags = answer.tags;
    renderChips();
  }
  lastSaved = new Date();
  showSavedUntil = Date.now() + SHOW_SAVED_MS;
  setTimeout(renderFoot, SHOW_SAVED_MS);
}

/** A change to the form: kept in the draft before Save, sent as it is made once saved. */
function change(next: Change): void {
  if (mode.kind === 'ready') {
    keepDraft();
    return;
  }
  if (mode.kind !== 'saved') return;
  const edits = mode.edits;
  problem = null;
  added = false;
  renderFoot();
  edits.change(next).then(renderFoot, (error: unknown) => showRefusal(error, retryEdits));
}

function retryEdits(): void {
  if (mode.kind !== 'saved') return;
  mode.edits.retry().then(renderFoot, (error: unknown) => showRefusal(error, retryEdits));
}

// Actions.

function commitTypedTags(): void {
  if (tagInput.value.trim() === '') return;
  const typed = tagInput.value;
  tagInput.value = '';
  setTags(withTags(fields.tags, typed));
}

async function save(): Promise<void> {
  if (mode.kind !== 'ready' || busy || values === null) return;
  commitTypedTags();
  busy = true;
  problem = null;
  renderFoot();
  try {
    const { make, draft: sent } = toSend(draft);
    if (make !== null) await ask({ kind: 'new-collection', title: make.title ?? '', id: make.id });
    const saved = await ask({ kind: 'save-page', tabId: tab.id, page: values, draft: sent });
    const after = afterSave(saved, sent, draft);
    busy = false;
    draft = after.draft;
    if (after.kind === 'in-bin') {
      toReady(after.page);
      return;
    }
    const failed = saved.afterSaveFailed;
    if (after.changes.length > 0 || after.make !== null || failed !== undefined || after.added) {
      toSaved(after.page, after.savedAt, after.shown);
      for (const each of after.changes) change(each);
      added = after.added;
      renderFoot();
      if (after.make !== null) void makeCollection(after.make.title ?? '', after.make.id);
      if (failed !== undefined) showHighlightFailed(failed, sent);
    } else {
      mode = { kind: 'saved-now' };
      renderFoot();
      closeAfterSave(document, {
        close,
        stay: () => {
          toSaved(after.page, after.savedAt);
        },
      });
    }
    await drafts.drop(tab.id);
  } catch (error) {
    busy = false;
    await showRefusal(error, () => void save());
  }
}

function showHighlightFailed(failed: Problem | null, sent: PageDraft): void {
  problem = { ...highlightFoot(failed), retry: () => void saveHighlightAgain(sent) };
  renderFoot();
}

/** Sends Save again for the highlight alone: the page is saved, so the worker only brings the item to `fields`. */
async function saveHighlightAgain(sent: PageDraft): Promise<void> {
  if (mode.kind !== 'saved' || busy || values === null) return;
  const { id } = mode.page;
  busy = true;
  renderFoot();
  try {
    const again = highlightAgain(sent, fields);
    const saved = await ask({ kind: 'save-page', tabId: tab.id, page: values, draft: again });
    busy = false;
    if (saved.afterSaveFailed === undefined) void loadHighlights(id);
    else showHighlightFailed(saved.afterSaveFailed, sent);
    renderFoot();
  } catch (error) {
    busy = false;
    await showRefusal(error, () => void saveHighlightAgain(sent));
  }
}

async function moveToBin(): Promise<void> {
  if (mode.kind !== 'saved' || busy) return;
  const page = { ...mode.page, ...mode.edits.item, ...fields };
  busy = true;
  try {
    const binned = await ask({ kind: 'bin', tabId: tab.id, address: tab.url, id: page.id });
    busy = false;
    showBinned(page, [], binned);
  } catch (error) {
    busy = false;
    await showRefusal(error, () => void moveToBin());
  }
}

function showBinned(page: SavedPage, before: string[], binned: Binned): void {
  const { ids, words, left } = binnedView(before, binned);
  mode = { kind: 'binned', page, ids };
  $('[data-binned-words]', HTMLElement).textContent = words;
  problem = left === null ? null : { ...left, retry: () => void binRest(page, ids) };
  renderFoot();
}

/** Try Again after Move to Bin left some of the page's highlights out of the Bin. */
async function binRest(page: SavedPage, before: string[]): Promise<void> {
  if (busy) return;
  busy = true;
  renderFoot();
  try {
    const binned = await ask({
      kind: 'bin',
      tabId: tab.id,
      address: tab.url,
      id: page.id,
      rest: true,
    });
    busy = false;
    showBinned(page, before, binned);
  } catch (error) {
    busy = false;
    await showRefusal(error, () => void binRest(page, before));
  }
}

async function restore(page: SavedPage, ids: string[]): Promise<void> {
  if (busy) return;
  busy = true;
  renderFoot();
  try {
    const restored = await ask({ kind: 'restore', tabId: tab.id, address: tab.url, ids });
    const item = restored.find((each) => each.id === page.id);
    await drafts.drop(tab.id);
    busy = false;
    toSaved({ ...page, ...(item ?? {}) });
  } catch (error) {
    busy = false;
    await showRefusal(error, () => void restore(page, ids));
  }
}

function setTags(tags: string[]): void {
  const before = fields.tags;
  fields.tags = tags;
  renderChips();
  const { add, remove } = tagChange(before, tags);
  if (add.length > 0 || remove.length > 0) change({ field: 'tags', add, remove });
}

function setCollection(id: string | null): void {
  if (fields.collection === id) return;
  fields.collection = id;
  renderForm();
  change({ field: 'collection', collection: id });
}

// The tag suggestions.

function renderSuggestions(): void {
  const found = ownedTags === null ? [] : suggestTags(ownedTags, tagInput.value, fields.tags);
  suggestions.replaceChildren();
  suggestions.hidden = found.length === 0;
  if (found.length === 0) return;
  activeSuggestion = Math.min(activeSuggestion, found.length - 1);
  found.forEach((tag, at) => {
    const item = document.createElement('div');
    item.className = 'mi';
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', String(at === activeSuggestion));
    item.textContent = tag;
    item.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      tagInput.value = '';
      setTags(withTags(fields.tags, tag));
      renderSuggestions();
    });
    suggestions.append(item);
  });
  const popup = popupBox.getBoundingClientRect();
  const input = tagInput.getBoundingClientRect();
  suggestions.style.left = `${String(Math.min(input.left - popup.left, popup.width - 176))}px`;
  suggestions.style.top = `${String(input.bottom - popup.top + 4)}px`;
}

// The collection picker.

function closePicker(): void {
  picker.hidden = true;
  naming = false;
  button('collection').setAttribute('aria-expanded', 'false');
}

async function renderPicker(): Promise<void> {
  const typed = findInput.value.trim();
  const query = typed.toLowerCase();
  findInput.placeholder = naming ? 'Collection Name' : 'Find a Collection';
  findInput.setAttribute('aria-label', findInput.placeholder);
  $('[data-new-label]', HTMLElement).textContent =
    naming || typed === '' ? 'New Collection…' : `New Collection “${typed}”`;
  let shown = [...collections];
  if (draft.newCollection !== null && !shown.some((each) => each.id === draft.newCollection?.id)) {
    shown.unshift(draft.newCollection);
  }
  if (query !== '') {
    shown = shown.filter((each) => (each.title ?? '').toLowerCase().includes(query));
    if (collections.length >= MOST_COLLECTIONS) {
      const found = await ask({ kind: 'collections', query: typed }).catch(() => []);
      if (findInput.value.trim() !== typed) return;
      shown = [...shown, ...found.filter((each) => !shown.some((one) => one.id === each.id))];
    }
  }
  const template = $('[data-option]', HTMLTemplateElement);
  pickerList.replaceChildren();
  pickerList.hidden = naming;
  for (const collection of shown) {
    const option = template.content.cloneNode(true) as DocumentFragment;
    find(option, '[data-option-text]', HTMLElement).textContent =
      collection.title ?? 'Untitled Collection';
    const choose = find(option, '.opt', HTMLButtonElement);
    choose.setAttribute('aria-pressed', String(collection.id === fields.collection));
    choose.addEventListener('click', () => {
      if (!collections.some((each) => each.id === collection.id)) collections.push(collection);
      setCollection(collection.id === fields.collection ? null : collection.id);
      closePicker();
      button('collection').focus();
    });
    pickerList.append(option);
  }
}

function openPicker(): void {
  const row = button('collection').closest('.row');
  const popup = popupBox.getBoundingClientRect();
  if (row !== null)
    picker.style.top = `${String(row.getBoundingClientRect().bottom - popup.top + 2)}px`;
  findInput.value = '';
  naming = false;
  picker.hidden = false;
  button('collection').setAttribute('aria-expanded', 'true');
  void renderPicker();
  findInput.focus();
}

async function makeCollection(title: string, id = uuidv7()): Promise<void> {
  closePicker();
  if (mode.kind === 'ready') {
    draft.newCollection = { id, title };
    setCollection(id);
    return;
  }
  try {
    collections.push(await ask({ kind: 'new-collection', title, id }));
    setCollection(id);
  } catch (error) {
    await showRefusal(error, () => void makeCollection(title, id));
  }
}

/** Grows the popup while a menu is open, so the menu never reaches past its edge. */
function fitMenus(): void {
  const bottoms = [suggestions, picker]
    .filter((menu) => !menu.hidden)
    .map((menu) => menu.offsetTop + menu.offsetHeight + 8);
  popupBox.style.minHeight = bottoms.length === 0 ? '' : `${String(Math.max(...bottoms))}px`;
}
const menuSizes = new ResizeObserver(fitMenus);
menuSizes.observe(suggestions);
menuSizes.observe(picker);

// Events.

note.addEventListener('input', () => {
  fields.note = note.value;
  fitNote();
  if (mode.kind === 'ready') keepDraft();
  else if (mode.kind === 'saved') notePause.restart();
});

const notePause = (() => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    change({ field: 'note', note: fields.note });
  };
  return {
    restart: () => {
      clearTimeout(timer);
      timer = setTimeout(flush, NOTE_PAUSE_MS);
    },
    flush,
  };
})();
note.addEventListener('blur', notePause.flush);
window.addEventListener('pagehide', () => {
  notePause.flush();
  commitTypedTags();
  if (mode.kind === 'saved') mode.edits.retry().catch(() => undefined);
});

tierSelect.addEventListener('change', () => {
  fields.tier = tierSelect.value === 'feed' ? 'feed' : 'library';
  renderForm();
  change({ field: 'tier', tier: fields.tier });
});

articleSwitch.addEventListener('click', () => {
  if (!hasArticle()) return;
  fields.articleText = !fields.articleText;
  renderForm();
  void saveArticleText(sync, fields.articleText).catch(() => undefined);
  change({ field: 'article', on: fields.articleText });
});

button('undo-article').addEventListener('click', () => {
  if (articleUndo === null) return;
  const { on, removed } = articleUndo;
  articleUndo = null;
  fields.articleText = !on;
  renderForm();
  void saveArticleText(sync, !on).catch(() => undefined);
  change({ field: 'article', on: !on, restore: removed });
});

tagInput.addEventListener('focus', () => {
  if (ownedTags !== null) return;
  ownedTags = [];
  ask({ kind: 'tags' }).then(
    (owned) => {
      ownedTags = owned;
      renderSuggestions();
    },
    () => undefined,
  );
});
tagInput.addEventListener('input', () => {
  activeSuggestion = 0;
  if (tagInput.value.includes(',')) commitTypedTags();
  renderSuggestions();
});
tagInput.addEventListener('blur', () => {
  suggestions.hidden = true;
  commitTypedTags();
});
tagInput.addEventListener('keydown', (event) => {
  const shown = [...suggestions.children];
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    if (shown.length === 0) return;
    event.preventDefault();
    activeSuggestion =
      (activeSuggestion + (event.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length;
    renderSuggestions();
  } else if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.isComposing) {
    event.preventDefault();
    const chosen = suggestions.hidden ? null : shown[activeSuggestion]?.textContent;
    if (chosen) {
      tagInput.value = '';
      setTags(withTags(fields.tags, chosen));
    } else commitTypedTags();
    renderSuggestions();
  } else if (event.key === 'Backspace' && tagInput.value === '' && fields.tags.length > 0) {
    setTags(fields.tags.slice(0, -1));
  } else if (event.key === 'Escape' && !suggestions.hidden) {
    event.preventDefault();
    suggestions.hidden = true;
  }
});
chips.addEventListener('click', (event) => {
  if (event.target === chips) tagInput.focus();
});

button('collection').addEventListener('click', () => {
  if (picker.hidden) openPicker();
  else closePicker();
});
findInput.addEventListener('input', () => void renderPicker());
findInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    if (naming) {
      naming = false;
      findInput.value = '';
      void renderPicker();
    } else {
      closePicker();
      button('collection').focus();
    }
  } else if (event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.isComposing) {
    event.preventDefault();
    const typed = findInput.value.trim();
    if (naming && typed !== '') void makeCollection(typed);
    else pickerList.querySelector<HTMLButtonElement>('.opt')?.click();
  } else if (event.key === 'ArrowDown') {
    event.preventDefault();
    pickerList.querySelector<HTMLButtonElement>('.opt')?.focus();
  }
});
pickerList.addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const options = [...pickerList.querySelectorAll<HTMLButtonElement>('.opt')];
  const at = options.indexOf(document.activeElement as HTMLButtonElement);
  const next = at + (event.key === 'ArrowDown' ? 1 : -1);
  if (next < 0) findInput.focus();
  else options[Math.min(next, options.length - 1)]?.focus();
});
button('new-collection').addEventListener('click', () => {
  const typed = findInput.value.trim();
  if (typed !== '' && !naming) {
    void makeCollection(typed);
    return;
  }
  naming = true;
  findInput.value = '';
  void renderPicker();
  findInput.focus();
});
document.addEventListener('pointerdown', (event) => {
  const target = event.target as Node;
  if (!picker.hidden && !picker.contains(target) && !button('collection').contains(target)) {
    closePicker();
  }
});

button('settings').addEventListener('click', openSettings);
button('save').addEventListener('click', () => void save());
button('problem').addEventListener('click', () => {
  if (problem !== null) act(problem.action);
});
button('bin').addEventListener('click', () => void moveToBin());
button('undo-bin').addEventListener('click', () => {
  if (mode.kind === 'binned') void restore(mode.page, mode.ids);
});
button('restore').addEventListener('click', () => {
  if (mode.kind === 'ready' && mode.inBin !== null) void restore(mode.inBin, [mode.inBin.id]);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !picker.hidden) {
    closePicker();
    return;
  }
  if (!pressesSave(event, focusOf(document.activeElement))) return;
  if (mode.kind !== 'ready') return;
  event.preventDefault();
  void save();
});

$('[data-save-key]', HTMLElement).textContent = navigator.userAgent.includes('Mac')
  ? '⌘↩'
  : 'Ctrl+↩';
setInterval(() => {
  if (mode.kind === 'saved') renderFoot();
}, 30_000);

// Opening.

async function currentTab(): Promise<Tab | undefined> {
  const asked = new URLSearchParams(location.search).get('tab');
  if (asked !== null) return browser.tabs.get(Number(asked));
  const [active] = await browser.tabs.query({ active: true, currentWindow: true });
  return active;
}

function watchTab(): void {
  browser.tabs.onUpdated.addListener((tabId, update) => {
    if (tabId !== tab.id) return;
    const elsewhere = update.url !== undefined && !samePage(update.url, tab.url);
    const reloading = update.status === 'loading' && update.url === undefined;
    if (elsewhere || reloading) close();
  });
  browser.tabs.onRemoved.addListener((tabId) => {
    if (tabId === tab.id) close();
  });
}

function showBlocked(): void {
  form.hidden = true;
  foot.hidden = true;
  $('[data-foot-sep]', HTMLElement).hidden = true;
  $('[data-blocked]', HTMLElement).hidden = false;
}

/** `kept`: whether the draft, kept for the tab or typed while the lookup ran, wins over a page saved elsewhere. */
async function lookUp(page: PageValues, kept: () => 'draft' | 'saved'): Promise<void> {
  try {
    const found = await ask({
      kind: 'lookup',
      tabId: tab.id,
      page: { address: page.address, canonical: page.canonical },
    });
    if (found.state === 'saved' && kept() === 'draft') toReady(null, found.page);
    else if (found.state === 'saved') toSaved(found.page);
    else toReady(found.state === 'binned' ? found.page : null);
  } catch (error) {
    toReady(null);
    await showRefusal(error, () => void lookUp(page, kept));
  }
}

async function open(): Promise<void> {
  const [status, found] = await Promise.all([ask({ kind: 'status' }), currentTab()]);
  if (status.state === 'none') {
    openConnect();
    return;
  }
  if (found?.id === undefined) return;
  tab = { ...found, id: found.id, url: found.url ?? '' };
  showHeader(found.title ?? '', tab.url);
  watchTab();
  if (!canReadPage(found.url)) {
    showBlocked();
    return;
  }
  const [settings, stored, read] = await Promise.all([
    loadSettings(sync),
    drafts.load(tab.id, tab.url),
    ask({ kind: 'page-values', tabId: tab.id }).catch(() => ({ readable: false as const })),
  ]);
  if (!read.readable) {
    showBlocked();
    return;
  }
  values = read.page;
  showHeader(values.title ?? found.title ?? '', tab.url);
  draft =
    stored ??
    newDraft({
      id: uuidv7(),
      page: settings.kinds.page,
      articleText: settings.articleText,
      hasArticle: hasArticle(),
    });
  if (!hasArticle()) draft.articleText = false;
  fields = draft;
  form.hidden = false;
  renderForm();
  renderFoot();
  void ask({ kind: 'page-picture', tabId: tab.id, page: values })
    .then((picture) => (picture === null ? undefined : drawPicture(picture)))
    .catch(() => undefined);
  if (status.state === 'lapsed') {
    mode = { kind: 'ready', inBin: null, elsewhere: null };
    problem = signedOutFoot('lapsed');
    renderFoot();
    return;
  }
  void ask({ kind: 'collections' }).then(
    (listed) => {
      collections = listed;
      draft = knownCollection(draft, listed);
      if (mode.kind === 'ready') {
        fields = draft;
        keepDraft();
      }
      renderForm();
    },
    () => undefined,
  );
  await lookUp(values, () => opensOn(draft, settings.kinds.page));
}

void open();
