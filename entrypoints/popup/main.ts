import { browser } from 'wxt/browser';
import { ask } from '../../lib/messages';

// Connecting happens in a tab, because Chrome closes a popup when another window takes focus.
const status = await ask({ kind: 'status' });
const page = status.state === 'connected' ? '/settings.html' : '/connect.html';
await browser.tabs.create({ url: browser.runtime.getURL(page) });
window.close();
