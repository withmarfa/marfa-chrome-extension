import { browser } from 'wxt/browser';
import { accessToGiveBack, originPattern } from './address';
import type { FlowDeps } from './connect-flow';
import { ask } from './messages';

export const ALL_SITES = { origins: ['<all_urls>'] };

export async function removeAccess(origin: string): Promise<void> {
  // Refused for access the manifest grants at install, which this access never is outside a test.
  await browser.permissions.remove({ origins: [originPattern(origin)] }).catch(() => false);
}

/** The flow's dependencies in an extension page: Chrome's prompts here, everything else in the worker. */
export const pageDeps: FlowDeps = {
  hadAccess: (origin) => browser.permissions.contains({ origins: [originPattern(origin)] }),
  requestAccess: (origin) => browser.permissions.request({ origins: [originPattern(origin)] }),
  removeAccess: async (origin) => {
    const status = await ask({ kind: 'status' });
    const given = accessToGiveBack(origin, status.state === 'none' ? null : status.origin);
    if (given !== null) await removeAccess(given);
  },
  begin: (begin) => ask({ kind: 'begin', begin }),
  launch: async (url) => {
    try {
      return (await browser.identity.launchWebAuthFlow({ url, interactive: true })) ?? null;
    } catch {
      return null;
    }
  },
  finish: (answer) => ask({ kind: 'finish', answer }),
};

/**
 * Turns off access to all sites and keeps the access to `marfa`, the connected Marfa's address, if any. Call it
 * from the click that turns the switch off.
 */
export async function removeAllSites(marfa: string | null): Promise<void> {
  // Chrome also removes every pattern `<all_urls>` contains, the Marfa's among them. It asks for that pattern
  // again without a prompt, as the extension removed it itself, and the click still counts after this wait.
  await browser.permissions.remove(ALL_SITES);
  if (marfa !== null) await browser.permissions.request({ origins: [originPattern(marfa)] });
}

/** The shortcut Chrome has for opening the extension, as Chrome shows it, or `null` when there is none. */
export async function actionShortcut(): Promise<string | null> {
  const commands = await browser.commands.getAll();
  const shortcut = commands.find((command) => command.name === '_execute_action')?.shortcut;
  return shortcut ? shortcut : null;
}
