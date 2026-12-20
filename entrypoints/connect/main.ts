import { browser } from 'wxt/browser';
import { shownAddress } from '../../lib/address';
import { connect, signInAgain, type Outcome } from '../../lib/connect-flow';
import { ask } from '../../lib/messages';
import { actionShortcut, ALL_SITES, pageDeps } from '../../lib/page-deps';
import { wordsFor, type Problem } from '../../lib/problems';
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

let issuerToAllow: string | null = null;
let drawn = false;

function show(view: keyof typeof views): void {
  for (const [name, element] of Object.entries(views)) element.hidden = name !== view;
  if (drawn) find(views[view], 'h1', HTMLElement).focus();
  drawn = true;
}

function showProblem(line: HTMLElement, problem: Problem | null): void {
  line.textContent = problem ? wordsFor(problem) : '';
  const aboutField = problem?.kind === 'empty' || problem?.kind === 'invalid';
  if (line === connectProblem) address.setAttribute('aria-invalid', String(aboutField));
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
    find(views.again, '[data-host]', HTMLElement).textContent = shownAddress(status.origin);
    show('again');
    return;
  }
  if (status.lastAddress && address.value === '') address.value = shownAddress(status.lastAddress);
  show('connect');
  address.focus();
}

async function settle(outcome: Outcome, line: HTMLElement): Promise<void> {
  if (outcome.kind === 'connected') {
    issuerToAllow = null;
    await render(outcome.status);
  } else if (outcome.kind === 'needs-access') {
    issuerToAllow = outcome.origin;
    line.textContent = `Your Marfa signs in at ${shownAddress(outcome.origin)}. Click Continue to allow Marfa for Chrome to reach it.`;
  } else {
    showProblem(line, outcome.problem);
  }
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
  const outcome = connect(issuerToAllow ?? address.value, pageDeps);
  void busy(submit, async () => {
    await settle(await outcome, connectProblem);
  });
});

address.addEventListener('input', () => {
  issuerToAllow = null;
  if (address.getAttribute('aria-invalid') === 'true') showProblem(connectProblem, null);
});

button(views.again, 'again').addEventListener('click', (event) => {
  againProblem.textContent = '';
  void busy(event.currentTarget as HTMLButtonElement, async () => {
    await settle(await signInAgain(pageDeps), againProblem);
  });
});

button(views.again, 'another').addEventListener('click', () => {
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
