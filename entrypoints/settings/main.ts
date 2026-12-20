import { browser } from 'wxt/browser';
import { shownAddress } from '../../lib/address';
import { signInAgain } from '../../lib/connect-flow';
import { find } from '../../lib/dom';
import { ask } from '../../lib/messages';
import { ALL_SITES, pageDeps } from '../../lib/page-deps';
import { wordsFor } from '../../lib/problems';
import type { Status } from '../../lib/session';
import { disconnectedNote, initialOf } from '../../lib/account';

const signed = find(document, '[data-signed]', HTMLElement);
const addressRow = find(document, '[data-address-row]', HTMLElement);
const unsigned = find(document, '[data-unsigned]', HTMLElement);
const note = find(document, '[data-note]', HTMLElement);
const button = (action: string) => find(document, `[data-action="${action}"]`, HTMLButtonElement);

function render(status: Status): void {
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
  const allowed = await browser.permissions.contains(ALL_SITES);
  find(document, '[data-all-sites-allowed]', HTMLElement).hidden = !allowed;
  button('all-sites').hidden = allowed;
}

async function refresh(): Promise<void> {
  render(await ask({ kind: 'status' }));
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

button('again').addEventListener('click', (event) => {
  const control = event.currentTarget as HTMLButtonElement;
  control.disabled = true;
  note.textContent = '';
  void signInAgain(pageDeps).then(async (outcome) => {
    if (outcome.kind === 'problem') note.textContent = wordsFor(outcome.problem);
    control.disabled = false;
    await refresh();
  });
});

button('connect').addEventListener('click', () => {
  void browser.tabs.create({ url: browser.runtime.getURL('/connect.html') });
});

button('all-sites').addEventListener('click', () => {
  void browser.permissions.request(ALL_SITES).then(renderAllSites);
});

browser.permissions.onAdded.addListener(() => void renderAllSites());
browser.permissions.onRemoved.addListener(() => void renderAllSites());
browser.storage.local.onChanged.addListener((changes) => {
  if ('connection' in changes) void refresh();
});

void refresh();
void renderAllSites();
