import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, relative } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { escapeNoncharacters } from '../build/chrome-utf8';

// Hosts that appear in the bundle as names, never as places a request goes.
const NAMED_ONLY = new Map([['www.w3.org', 'XML and SVG namespaces']]);

const PERMISSIONS = new Set(['storage', 'identity', 'activeTab', 'scripting', 'contextMenus']);

const ADDRESS = /\b(?:https?|wss?|ftp):\/\/([a-z0-9.-]+)/gi;
// Anchored on what opens a string, a template or a CSS url(), so a comment or a regex is not taken for one.
const NO_SCHEME = /["'`(=]\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi;
const ASSEMBLED = /\b(?:https?|wss?|ftp):\/\/(?![a-z0-9.-])/i;
const ASSEMBLED_HOST = '(assembled)';

function hostsIn(text: string): Set<string> {
  const hosts = new Set(
    [...text.matchAll(ADDRESS), ...text.matchAll(NO_SCHEME)].map((match) =>
      (match[1] ?? '').toLowerCase(),
    ),
  );
  if (ASSEMBLED.test(text)) hosts.add(ASSEMBLED_HOST);
  return hosts;
}

async function filesUnder(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

let outDir: string;
let manifest: Record<string, unknown>;
let texts: Map<string, string>;

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'marfa-chrome-bundle-'));
  // Built in a process of its own: Vitest's transform cannot load WXT's builder.
  await promisify(execFile)(process.execPath, [
    '--input-type=module',
    '--eval',
    `import { build } from 'wxt'; await build({ outDir: ${JSON.stringify(outDir)} });`,
  ]);
  const folder = join(outDir, 'chrome-mv3');
  texts = new Map();
  for (const file of await filesUnder(folder)) {
    if (['.js', '.html', '.css', '.json'].includes(extname(file))) {
      texts.set(relative(folder, file), await readFile(file, 'utf8'));
    }
  }
  manifest = JSON.parse(texts.get('manifest.json') ?? '{}') as Record<string, unknown>;
});

afterAll(async () => {
  await rm(outDir, { recursive: true, force: true });
});

describe('the address scan', () => {
  it('finds a host written into code', () => {
    expect(hostsIn('fetch("https://Telemetry.example/v1", { keepalive: true })')).toEqual(
      new Set(['telemetry.example']),
    );
  });

  it.each([
    ["new Image().src = '//stats.example/p.gif'", 'stats.example'],
    ['link.href = "//fonts.example/css"', 'fonts.example'],
    ['el.innerHTML = \'<img src="//stats.example/x">\'', 'stats.example'],
    ['a{background:url(//cdn.example/bg.png)}', 'cdn.example'],
    ['img.src=`//pixel.example/${id}`', 'pixel.example'],
  ])('finds a host written without its scheme: %s', (code, host) => {
    expect(hostsIn(code)).toEqual(new Set([host]));
  });

  it.each([
    'img.src = `https://${host}/p.gif`',
    'new WebSocket("wss://" + host)',
    'fetch("https://".concat(host, "/v1"))',
  ])('finds an address assembled at run time: %s', (code) => {
    expect(hostsIn(code)).toEqual(new Set([ASSEMBLED_HOST]));
  });

  it('leaves alone a pattern that only tests for a scheme', () => {
    expect(hostsIn(String(/^[a-z][a-z0-9+.-]*:\/\//i))).toEqual(new Set());
    expect(hostsIn('const half = total // 2;\n// see the notes.below')).toEqual(new Set());
  });
});

// Each holds the one call that may send, so any other line that sends fails the scan. The worker hands its
// one `fetch` to the session, which sends only to the Marfa the owner chose. `lib/page-fetch.ts` asks for a
// resource the page names, without cookies or a referrer, from the worker or from inside the page.
const SENDS = new Map([
  ['entrypoints/background.ts', 'globalThis.fetch('],
  ['lib/page-fetch.ts', 'globalThis.fetch(url, NO_CREDENTIALS)'],
]);
const SENDING = new RegExp(
  [
    /(?<![\w.])fetch\(|\b(globalThis|self|window)\.fetch\b/,
    /\b(XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|insertAdjacentHTML)\b/,
    /\bnew\s+Image\b|\.(src|srcset|href|poster|innerHTML|outerHTML)\s*=(?!=)/,
    /\bsetAttribute\(\s*['"`](src|srcset|href|poster)['"`]/,
    /(?<![\w.$-])url\(/,
  ]
    .map((part) => part.source)
    .join('|'),
);
const LOADING_CSS = /(?<![\w-])url\(|@import\b/i;

describe('the source', () => {
  it('sends from one place only', async () => {
    const root = new URL('..', import.meta.url).pathname;
    const found: string[] = [];
    for (const folder of ['entrypoints', 'lib', 'assets']) {
      const files = await filesUnder(join(root, folder)).catch(() => []);
      for (const file of files) {
        const path = relative(root, file);
        const text = await readFile(file, 'utf8');
        const allowed = SENDS.get(path);
        const loads = extname(file) === '.css' ? LOADING_CSS : SENDING;
        const lines = text.split('\n').filter((line) => loads.test(line));
        if (lines.some((line) => !allowed || !line.includes(allowed))) found.push(path);
      }
    }
    expect(found).toEqual([]);
  });

  it.each([
    "void fetch('https://telemetry.example/v1');",
    'navigator.sendBeacon(url, data);',
    'const socket = new WebSocket(address);',
    'const events = new EventSource(address);',
    'const pixel = new Image();',
    'pixel.src = address;',
    'link.href = address;',
    "frame.srcset = '1x';",
    'box.innerHTML = markup;',
    "box.insertAdjacentHTML('beforeend', markup);",
    'video.poster = address;',
    "img.setAttribute('src', address);",
    'img.setAttribute("srcset", address);',
    'link.setAttribute(`href`, address);',
    "video.setAttribute( 'poster', address);",
    'box.style.backgroundImage = `url(${address})`;',
    "box.style.background = 'url(' + address + ')';",
  ])('finds a line that could send: %s', (line) => {
    expect(SENDING.test(line)).toBe(true);
  });

  it.each(['a { background: url(/x.png); }', "@import 'more.css';", 'b { mask: URL("x.svg") }'])(
    'finds a stylesheet line that could load: %s',
    (line) => {
      expect(LOADING_CSS.test(line)).toBe(true);
    },
  );

  it('leaves alone a stylesheet line that loads nothing', () => {
    expect(LOADING_CSS.test('a { color: var(--accent-url); }')).toBe(false);
  });

  it.each([
    'const answer = await this.deps.fetch(input);',
    'if (link.href === address) return;',
    'return url.href;',
    "address.setAttribute('aria-invalid', 'true');",
    'function base64url(bytes) {',
    'const url = new URL(address);',
  ])('leaves alone a line that cannot send: %s', (line) => {
    expect(SENDING.test(line)).toBe(false);
  });
});

describe('the built extension', () => {
  it('names no host it could send to', () => {
    const found = new Map<string, string>();
    for (const [file, text] of texts) {
      for (const host of hostsIn(text)) if (!NAMED_ONLY.has(host)) found.set(host, file);
    }
    expect(Object.fromEntries(found)).toEqual({});
  });

  it('holds no host access until the owner grants it', () => {
    expect(manifest.host_permissions ?? []).toEqual([]);
    expect(manifest.optional_host_permissions).toEqual(['<all_urls>']);
    expect(manifest.content_scripts ?? []).toEqual([]);
  });

  it('asks only for the permissions it uses', () => {
    const asked = (manifest.permissions ?? []) as string[];
    expect(asked.filter((permission) => !PERMISSIONS.has(permission))).toEqual([]);
  });

  it('holds no script Chrome refuses to inject for holding a Unicode noncharacter', () => {
    const refused = [...texts]
      .filter(([file, text]) => file.endsWith('.js') && escapeNoncharacters(text) !== text)
      .map(([file]) => file);
    expect(refused).toEqual([]);
  });

  it('opens no door for another extension or a web page', () => {
    expect(manifest.externally_connectable).toBeUndefined();
    expect(manifest.web_accessible_resources ?? []).toEqual([]);
    expect(manifest.update_url).toBeUndefined();
  });
});
