import { browser } from 'wxt/browser';
import { shownAddress } from '../../lib/address';
import { connect, signIn, wordsAfter, type Outcome } from '../../lib/connect-flow';
import { ask } from '../../lib/messages';
import { actionShortcut, ALL_SITES, pageDeps } from '../../lib/page-deps';
import type { Status } from '../../lib/session';
import { find } from '../../lib/dom';

const views = {
  connect: find(document, '#connect', HTMLElement),
  again: find(document, '#again', HTMLElement),
  connected: find(document, '#connected', HTMLElement),
};
const form = find(views.connect, 'form', HTMLFormElement);
const address = find(document, '#address', HTMLInputElement);
const connectProblem = find(document, '#connect-problem', HTMLElement);
const againProblem = find(document, '#again-problem', HTMLElement);
const button = (view: HTMLElement, action: string) =>
  find(view, `[data-action="${action}"]`, HTMLButtonElement);

/** Where the owner's Marfa said it signs in, for the next click to ask Chrome for. */
let movedTo: string | undefined;
let lapsed: Status | undefined;
let drawn = false;

function show(view: keyof typeof views): void {
  for (const [name, element] of Object.entries(views)) element.hidden = name !== view;
  if (drawn) find(views[view], 'h1', HTMLElement).focus();
  drawn = true;
}

async function renderConnected(status: Status & { state: 'connected' }): Promise<void> {
  const lede = find(views.connected, '[data-signed-in]', HTMLElement);
  const host = shownAddress(status.origin);
  if (status.username) {
    const name = document.createElement('bdi');
    name.textContent = status.username;
    lede.replaceChildren('Signed in as ', name, ` at ${host}.`);
  } else {
    lede.textContent = `Signed in at ${host}.`;
  }
  const shortcut = await actionShortcut();
  const pin = find(views.connected, '[data-pin]', HTMLElement);
  find(pin, '[data-shortcut]', HTMLElement).textContent = shortcut
    ? `Or press ${shortcut} on any page.`
    : '';
  pin.classList.toggle('two', shortcut !== null);
  await renderAllSites();
  show('connected');
}

async function renderAllSites(): Promise<void> {
  const allowed = await browser.permissions.contains(ALL_SITES);
  button(views.connected, 'all-sites').hidden = allowed;
  find(views.connected, '[data-all-sites-allowed]', HTMLElement).hidden = !allowed;
}

function render(status: Status): Promise<void> | void {
  if (status.state === 'connected') return renderConnected(status);
  if (status.state === 'lapsed') {
    lapsed = status;
    find(views.again, '[data-host]', HTMLElement).textContent = shownAddress(status.origin);
    show('again');
    return;
  }
  if (status.lastAddress && address.value === '') address.value = shownAddress(status.lastAddress);
  show('connect');
  address.focus();
}

async function settle(
  outcome: Outcome,
  line: HTMLElement,
  button: string,
  kept?: Status,
): Promise<void> {
  movedTo = outcome.kind === 'needs-access' ? outcome.origin : undefined;
  if (outcome.kind === 'connected') await render(outcome.status);
  else line.textContent = wordsAfter(outcome, button, kept);
}

async function busy(control: HTMLButtonElement, work: () => Promise<void>): Promise<void> {
  control.disabled = true;
  try {
    await work();
  } finally {
    control.disabled = false;
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const submit = find(form, 'button[type="submit"]', HTMLButtonElement);
  if (submit.disabled) return;
  connectProblem.textContent = '';
  // Started before anything is awaited: Chrome asks for the address only during the click.
  const connecting = connect(movedTo ?? address.value, pageDeps);
  void busy(submit, async () => {
    const outcome = await connecting;
    const problem = outcome.kind === 'problem' ? outcome.problem.kind : null;
    address.setAttribute('aria-invalid', String(problem === 'empty' || problem === 'invalid'));
    await settle(outcome, connectProblem, 'Continue');
  });
});

address.addEventListener('input', () => {
  movedTo = undefined;
  connectProblem.textContent = '';
  address.setAttribute('aria-invalid', 'false');
});

button(views.again, 'again').addEventListener('click', (event) => {
  againProblem.textContent = '';
  const signingIn = signIn({ purpose: 'again', origin: movedTo }, pageDeps);
  void busy(event.currentTarget as HTMLButtonElement, async () => {
    await settle(await signingIn, againProblem, 'Sign In Again', lapsed);
  });
});

button(views.again, 'another').addEventListener('click', () => {
  movedTo = undefined;
  address.value = '';
  show('connect');
  address.focus();
});

button(views.connected, 'all-sites').addEventListener('click', () => {
  void browser.permissions.request(ALL_SITES).then(renderAllSites);
});

button(views.connected, 'done').addEventListener('click', () => {
  void browser.tabs.getCurrent().then(async (tab) => {
    if (tab?.id) await browser.tabs.remove(tab.id);
    else window.close();
  });
});

browser.permissions.onAdded.addListener(() => void renderAllSites());
browser.permissions.onRemoved.addListener(() => void renderAllSites());

void ask({ kind: 'status' }).then(render);
