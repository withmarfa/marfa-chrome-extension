import { parseDate } from './dates';

/** What the page tells about itself, read from its markup when the owner acts. */
export interface PageMetadata {
  /** The tab's own address. */
  address: string;
  /** The page's canonical address, when `acceptCanonical` keeps it. */
  canonical: string | null;
  title: string | null;
  description: string | null;
  author: string | null;
  /** As the page writes it, so a date field keeps the page's own day. */
  published: string | null;
  image: string | null;
  language: string | null;
  siteName: string | null;
  favicon: string | null;
  selection: string | null;
}

/** The article Defuddle found on the page, as Markdown. */
export interface Article {
  markdown: string;
  wordCount: number;
}

export type ArticleRead =
  { article: Article } | { article: null; reason: 'too-large' | 'empty' | 'failed' | 'timed-out' };

export interface PageValues extends PageMetadata {
  article: ArticleRead;
}

const LANGUAGE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;

function text(value: string | null | undefined): string | null {
  const trimmed = value?.replace(/\s+/g, ' ').trim();
  return trimmed ? trimmed : null;
}

function meta(doc: Document, ...keys: string[]): string | null {
  for (const key of keys) {
    for (const element of doc.querySelectorAll(
      `meta[property="${key}" i], meta[name="${key}" i], meta[itemprop="${key}" i]`,
    )) {
      const value = text(element.getAttribute('content'));
      if (value) return value;
    }
  }
  return null;
}

/** An http or https address, resolved against the page; `null` for anything else. */
export function webAddress(value: string | null | undefined, base: string): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed, base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function bareHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, '');
}

function samePage(a: URL, b: URL): boolean {
  const path = (url: URL) => url.pathname.replace(/\/+$/, '') || '/';
  return bareHost(a) === bareHost(b) && path(a) === path(b);
}

/**
 * The canonical address to keep, or `null`. A canonical on another host is ignored, and so is one at the
 * site's root when the tab isn't there, which some single-page apps set on every page.
 */
export function acceptCanonical(canonical: string | null, address: string): string | null {
  if (!canonical) return null;
  const tab = new URL(address);
  const url = new URL(canonical);
  if (bareHost(url) !== bareHost(tab)) return null;
  const atRoot = (u: URL) => u.pathname.replace(/\/+$/, '') === '' && u.search === '';
  if (atRoot(url) && !atRoot(tab)) return null;
  return url.href;
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

function jsonLd(doc: Document): Record<string, Json>[] {
  const found: Record<string, Json>[] = [];
  const visit = (node: Json) => {
    if (Array.isArray(node)) {
      node.forEach(visit);
    } else if (node && typeof node === 'object') {
      found.push(node);
      if ('@graph' in node) visit(node['@graph'] ?? null);
    }
  };
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      visit(JSON.parse(script.textContent) as Json);
    } catch {
      // A page's broken JSON-LD tells nothing; the rest of its markup still does.
    }
  }
  return found;
}

const ARTICLE_TYPES =
  /^(?:Article|NewsArticle|BlogPosting|Report|ScholarlyArticle|TechArticle|WebPage)$/;

function isArticle(node: Record<string, Json>): boolean {
  const type = node['@type'];
  const types = Array.isArray(type) ? type : [type];
  return types.some((t) => typeof t === 'string' && ARTICLE_TYPES.test(t));
}

function nameOf(value: Json | undefined): string | null {
  if (typeof value === 'string') return text(value);
  if (Array.isArray(value)) {
    const names = value.map(nameOf).filter((name): name is string => name !== null);
    return names.length > 0 ? names.join(', ') : null;
  }
  if (value && typeof value === 'object') return nameOf(value.name);
  return null;
}

function addressOf(value: Json | undefined): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return addressOf(value[0]);
  if (value && typeof value === 'object') return addressOf(value.url ?? value.contentUrl);
  return null;
}

function notAddress(value: string | null): string | null {
  return value && !/^https?:/i.test(value) ? value : null;
}

/** A language tag in BCP 47's form, from `en_GB` or `en-GB`, or `null`. */
export function languageTag(value: string | null | undefined): string | null {
  const tag = value?.trim().replace(/_/g, '-');
  return tag && LANGUAGE.test(tag) ? tag : null;
}

/**
 * Reads what the page says about itself. `og:` tags describe the page they name with `og:url`: after a
 * single-page app moves to another page they can still describe the last one, so they count only when they
 * name this page or name none, and the document's own title wins otherwise.
 */
export function readMetadata(doc: Document, address: string): PageMetadata {
  const base =
    webAddress(doc.querySelector('base[href]')?.getAttribute('href'), address) ?? address;
  const here = new URL(address);
  const ogUrl = webAddress(meta(doc, 'og:url'), base);
  const og = ogUrl === null || samePage(new URL(ogUrl), here);
  const graph = jsonLd(doc).filter(isArticle);
  const ld = (key: string) => graph.map((node) => node[key]).find((value) => value != null);

  const canonicalLink = doc.querySelector('link[rel~="canonical" i]')?.getAttribute('href');
  const icon =
    doc.querySelector('link[rel~="icon" i]')?.getAttribute('href') ??
    doc.querySelector('link[rel~="apple-touch-icon" i]')?.getAttribute('href');

  return {
    address,
    canonical: acceptCanonical(webAddress(canonicalLink, base), address),
    title: (og ? meta(doc, 'og:title') : null) ?? text(doc.title) ?? meta(doc, 'twitter:title'),
    description:
      (og ? meta(doc, 'og:description') : null) ?? meta(doc, 'description', 'twitter:description'),
    author:
      notAddress(meta(doc, 'author', 'article:author', 'parsely-author', 'sailthru.author')) ??
      nameOf(ld('author')) ??
      text(doc.querySelector('[rel~="author" i]')?.textContent),
    published:
      [
        meta(doc, 'article:published_time', 'datePublished', 'parsely-pub-date', 'date'),
        typeof ld('datePublished') === 'string' ? (ld('datePublished') as string) : null,
        doc.querySelector('time[datetime]')?.getAttribute('datetime'),
      ]
        .map((value) => value?.trim())
        .find((value) => value !== undefined && parseDate(value) !== null) ?? null,
    image:
      webAddress(og ? meta(doc, 'og:image', 'og:image:url', 'og:image:secure_url') : null, base) ??
      webAddress(meta(doc, 'twitter:image', 'twitter:image:src'), base) ??
      webAddress(addressOf(ld('image')), base) ??
      webAddress(doc.querySelector('link[rel~="image_src" i]')?.getAttribute('href'), base),
    language:
      languageTag(doc.documentElement.getAttribute('lang')) ??
      languageTag(
        doc.querySelector('meta[http-equiv="content-language" i]')?.getAttribute('content'),
      ) ??
      languageTag(meta(doc, 'og:locale')),
    siteName: meta(doc, 'og:site_name', 'application-name') ?? nameOf(ld('publisher')) ?? null,
    favicon: webAddress(icon, base),
    selection: doc.getSelection()?.toString().trim() || null,
  };
}
