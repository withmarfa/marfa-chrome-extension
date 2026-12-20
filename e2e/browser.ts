// What the end-to-end scripts share: the Marfa they run against, the built extension in Chromium, and signing in
// on Marfa's own approval page.
import { cp, readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { chromium, type BrowserContext, type Page, type Worker } from 'playwright';

export const EXTENSION_ID = 'mkcmhkdbkmdahgcomfagibpelcbfande';
const BUILT = new URL('../.output/chrome-mv3', import.meta.url).pathname;

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} (e2e/README.md).`);
  return value;
}

export const MARFA = new URL(need('MARFA_E2E_URL')).origin;
export const USERNAME = need('MARFA_E2E_USERNAME');
const PASSWORD = need('MARFA_E2E_PASSWORD');

let failed = 0;
export function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail && !ok ? `: ${detail}` : ''}`);
}

/** Prints the outcome and sets the exit code. */
export function report(): void {
  console.log(failed === 0 ? 'ALL PASSED' : `${String(failed)} FAILED`);
  process.exitCode = failed === 0 ? 0 : 1;
}

export async function listen(handler: Parameters<typeof createServer>[1]): Promise<Server> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

export const portOf = (server: Server) => (server.address() as AddressInfo).port;

// Chrome's own prompt for host access can't be answered in a test, so the copy under test is granted the
// test hosts at install, and `chrome.permissions.request` resolves at once, as it does once the owner allows.
export async function extensionCopy(
  folder: string,
  hosts: string[],
  contentScript?: { matches: string[]; code: string },
): Promise<string> {
  await cp(BUILT, folder, { recursive: true });
  const manifestPath = join(folder, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
  manifest.host_permissions = hosts;
  if (contentScript) {
    manifest.content_scripts = [{ matches: contentScript.matches, js: ['probe.js'] }];
    await writeFile(join(folder, 'probe.js'), contentScript.code);
  }
  await writeFile(manifestPath, JSON.stringify(manifest));
  return folder;
}

export async function launch(profile: string, extension: string): Promise<BrowserContext> {
  return chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: process.env.MARFA_E2E_HEADED !== '1',
    viewport: { width: 1280, height: 715 },
    deviceScaleFactor: 2,
    // Without these, Chromium on macOS asks the login keychain for its storage key, which raises a prompt.
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      '--use-mock-keychain',
      '--password-store=basic',
    ],
  });
}

export async function workerOf(context: BrowserContext): Promise<Worker> {
  return context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker');
}

export async function openPage(context: BrowserContext, path: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${EXTENSION_ID}/${path}`);
  return page;
}

/**
 * Signs the owner in on Marfa's page in the approval window, if it asks, and allows what it offers. Answers the
 * page's words, or `null` when Marfa approved without showing a page, as it does for an app it already holds.
 */
export async function approve(
  context: BrowserContext,
  start: () => Promise<unknown>,
  options: { mayPass?: boolean } = {},
): Promise<string | null> {
  const opened = context
    .waitForEvent('page', {
      predicate: (page) => page.url().startsWith(MARFA),
      timeout: options.mayPass ? 8_000 : 30_000,
    })
    .catch((error: unknown) => {
      if (options.mayPass) return null;
      throw error;
    });
  const started = start();
  const window = await opened;
  if (!window) {
    await started;
    return null;
  }
  await window.waitForLoadState();
  if (window.url().includes('/auth/sign-in')) {
    await window.fill('#username', USERNAME);
    await window.fill('#password', PASSWORD);
    await window.click('button[type=submit]');
  }
  const allow = window.locator('button[name=decision][value=approve]');
  await allow.waitFor({ timeout: 15_000 });
  const offered = (await window.locator('body').innerText()).replace(/\s+/g, ' ');
  await allow.click();
  await window.waitForEvent('close', { timeout: 15_000 });
  await started;
  return offered;
}
