import { browser } from 'wxt/browser';
import { originPattern } from './address';
import type { FlowDeps } from './connect-flow';
import { ask } from './messages';

export const ALL_SITES = { origins: ['<all_urls>'] };

/** The flow's dependencies in an extension page: Chrome's prompts here, everything else in the worker. */
export const pageDeps: FlowDeps = {
  hadAccess: (origin) => browser.permissions.contains({ origins: [originPattern(origin)] }),
  requestAccess: (origin) => browser.permissions.request({ origins: [originPattern(origin)] }),
  removeAccess: async (origin) => {
    if (await browser.permissions.contains(ALL_SITES)) return;
    // Refused for access the manifest grants at install, which this access never is outside a test.
    await browser.permissions.remove({ origins: [originPattern(origin)] }).catch(() => false);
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

/** The shortcut Chrome has for opening the extension, as Chrome shows it, or `null` when there is none. */
export async function actionShortcut(): Promise<string | null> {
  const commands = await browser.commands.getAll();
  const shortcut = commands.find((command) => command.name === '_execute_action')?.shortcut;
  return shortcut ? shortcut : null;
}
