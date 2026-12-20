import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, relative } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Hosts that appear in the bundle as names, never as places a request goes.
const NAMED_ONLY = new Map([['www.w3.org', 'XML and SVG namespaces']]);

const PERMISSIONS = new Set(['storage', 'identity']);

const ADDRESS = /\b(?:https?|wss?|ftp):\/\/([a-z0-9.-]+)/gi;

function hostsIn(text: string): Set<string> {
  return new Set([...text.matchAll(ADDRESS)].map((match) => (match[1] ?? '').toLowerCase()));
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

  it('opens no door for another extension or a web page', () => {
    expect(manifest.externally_connectable).toBeUndefined();
    expect(manifest.web_accessible_resources ?? []).toEqual([]);
    expect(manifest.update_url).toBeUndefined();
  });
});
