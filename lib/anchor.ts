/*!
 * Quote matching adapted from the Hypothesis client (src/annotator/anchoring/match-quote.ts).
 *
 * Copyright (c) 2013-2019 Hypothes.is Project and contributors
 *
 * Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
 * following conditions are met:
 *
 * 1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following
 *    disclaimer.
 * 2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the
 *    following disclaimer in the documentation and/or other materials provided with the distribution.
 *
 * THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
 * INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
 * DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
 * SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
 * SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY,
 * WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
 * OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
 */
import approxSearch, { type Match } from 'approx-string-match';

/**
 * A passage as Marfa's `core.highlight` anchors it: its quote, about 32 characters either side, and where it is, in
 * UTF-16 code units of the body's text with each `<br>` read as a space. The end is exclusive.
 */
export interface Quote {
  exact: string;
  prefix: string;
  suffix: string;
  start: number;
  end: number;
}

/** A stored quote, whose position may be missing. */
export type Anchor = Pick<Quote, 'exact' | 'prefix' | 'suffix'> & { start?: number };

/** The longest quote a `core.highlight` holds: Marfa's limit for a string field. */
export const MOST_QUOTE = 100_000;

const CONTEXT = 32;
/** Below this score a match is too poor to paint, and the highlight is not found. */
const LEAST_SCORE = 0.5;
/** The most errors a match may have: about one in eight characters of the quote. */
const ERRORS_PER_CHARACTER = 1 / 8;
/** How alike the words beside a match must be to the stored context for it to agree. */
const AGREEING_CONTEXT = 0.75;
/** A quote at least this long is distinct enough to stand on its own; a shorter one is likely to be common. */
const DISTINCT_QUOTE = CONTEXT;
/** How far from its position hint a match still counts as at its place. */
const NEAR = 4 * CONTEXT;

interface Segment {
  node: Node;
  start: number;
  /** A text node; otherwise a `<br>`, which reads as one space. */
  text: boolean;
}

/** Elements whose text Marfa counts but the page never shows as text. */
const UNSEEN = new Set(['script', 'style', 'template', 'noscript', 'textarea']);

function isBreak(node: Node): boolean {
  return node.nodeType === Node.ELEMENT_NODE && (node as Element).localName === 'br';
}

function isLow(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

function isHigh(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function exactMatches(text: string, quote: string): Match[] {
  const found: Match[] = [];
  for (let at = text.indexOf(quote); at !== -1; at = text.indexOf(quote, at + 1)) {
    found.push({ start: at, end: at + quote.length, errors: 0 });
  }
  return found;
}

function search(text: string, quote: string, maxErrors: number): Match[] {
  const exact = exactMatches(text, quote);
  return exact.length > 0 ? exact : approxSearch(text, quote, maxErrors);
}

function similarity(text: string, expected: string): number {
  if (expected.length === 0 || text.length === 0) return 0;
  const [best] = search(text, expected, expected.length);
  return best === undefined ? 0 : 1 - best.errors / expected.length;
}

/**
 * The best place for the quote in `text`, scored as Hypothesis scores it, or `null`. A match must be close to the quote
 * itself; an inexact one needs the words beside it to agree; and a short exact quote, which is likely to be common,
 * needs them to agree too unless it is still near its place.
 */
function matchQuote(text: string, anchor: Anchor): { start: number; end: number } | null {
  const { exact, prefix, suffix, start: hint } = anchor;
  if (exact.length === 0) return null;
  const maxErrors = Math.min(256, Math.round(exact.length * ERRORS_PER_CHARACTER));
  const matches = search(text, exact, maxErrors);
  let best: { start: number; end: number; score: number } | null = null;
  for (const match of matches) {
    const quoteScore = 1 - match.errors / exact.length;
    const prefixScore = prefix
      ? similarity(text.slice(Math.max(0, match.start - prefix.length), match.start), prefix)
      : null;
    const suffixScore = suffix
      ? similarity(text.slice(match.end, match.end + suffix.length), suffix)
      : null;
    const context = [prefixScore, suffixScore].filter((score) => score !== null);
    const agrees = context.length === 0 || Math.max(...context) >= AGREEING_CONTEXT;
    const near = hint !== undefined && Math.abs(match.start - hint) <= NEAR;
    if (!agrees && (match.errors > 0 || (exact.length < DISTINCT_QUOTE && !near))) continue;
    const posScore = hint === undefined ? 1 : 1 - Math.abs(match.start - hint) / text.length;
    const score =
      (50 * quoteScore + 20 * (prefixScore ?? 1) + 20 * (suffixScore ?? 1) + 2 * posScore) / 92;
    if (best === null || score > best.score) best = { start: match.start, end: match.end, score };
  }
  return best !== null && best.score >= LEAST_SCORE ? { start: best.start, end: best.end } : null;
}

/** The text of a page's body as Marfa counts it, read once and used for every highlight on one pass. */
export class PageText {
  private constructor(
    private readonly doc: Document,
    readonly text: string,
    /** `text` with the text the page never shows blanked out, so a quote is never found there. */
    private readonly shown: string,
    private readonly segments: Segment[],
    private readonly starts: Map<Node, number>,
  ) {}

  static of(root: Element): PageText {
    const parts: string[] = [];
    const shown: string[] = [];
    let hidden = false;
    const segments: Segment[] = [];
    const starts = new Map<Node, number>();
    let length = 0;
    const walker = root.ownerDocument.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    );
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = node.nodeType === Node.TEXT_NODE;
      if (!text && !isBreak(node)) continue;
      const data = text ? (node.nodeValue ?? '') : ' ';
      segments.push({ node, start: length, text });
      starts.set(node, length);
      parts.push(data);
      if (text && UNSEEN.has(node.parentElement?.localName ?? '')) {
        hidden = true;
        shown.push('\0'.repeat(data.length));
      } else {
        shown.push(data);
      }
      length += data.length;
    }
    const all = parts.join('');
    return new PageText(root.ownerDocument, all, hidden ? shown.join('') : all, segments, starts);
  }

  /** Where a boundary falls in the text: before the first text or `<br>` that follows it. */
  private offsetOf(container: Node, offset: number): number {
    const start = this.starts.get(container);
    if (start !== undefined && container.nodeType === Node.TEXT_NODE) return start + offset;
    const point = this.doc.createRange();
    point.setStart(container, offset);
    const after = this.firstWhere((segment) => point.comparePoint(segment.node, 0) >= 0);
    return this.segments[after]?.start ?? this.text.length;
  }

  /** The index of the first segment that passes `test`, which fails for every segment before it. */
  private firstWhere(test: (segment: Segment) => boolean): number {
    let low = 0;
    let high = this.segments.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const segment = this.segments[middle];
      if (segment === undefined || test(segment)) high = middle;
      else low = middle + 1;
    }
    return low;
  }

  /** The selection's quote, without whitespace at either end, or `null` when it holds nothing but whitespace. */
  describe(range: Range): Quote | null {
    let start = this.offsetOf(range.startContainer, range.startOffset);
    let end = this.offsetOf(range.endContainer, range.endOffset);
    while (start < end && /\s/.test(this.text.charAt(start))) start++;
    while (end > start && /\s/.test(this.text.charAt(end - 1))) end--;
    if (start >= end) return null;
    let prefix = this.text.slice(Math.max(0, start - CONTEXT), start);
    let suffix = this.text.slice(end, end + CONTEXT);
    if (prefix.length > 0 && isLow(prefix.charCodeAt(0))) prefix = prefix.slice(1);
    if (suffix.length > 0 && isHigh(suffix.charCodeAt(suffix.length - 1))) {
      suffix = suffix.slice(0, -1);
    }
    return { exact: this.text.slice(start, end), prefix, suffix, start, end };
  }

  /** Where the quote is now: at its position when the text there is the quote, else its best match, else `null`. */
  find(anchor: Anchor): { start: number; end: number } | null {
    const { exact, start } = anchor;
    if (start !== undefined && this.shown.slice(start, start + exact.length) === exact) {
      return { start, end: start + exact.length };
    }
    return matchQuote(this.shown, anchor);
  }

  /** A range over the text from `start` to `end`, from its first text node to its last, leaving out `<br>`s. */
  range(start: number, end: number): Range {
    const range = this.doc.createRange();
    const endsAfter = (offset: number) => (segment: Segment) =>
      segment.start + lengthOf(segment) > offset;
    let first = this.firstWhere(endsAfter(start));
    while (this.segments[first]?.text === false) first++;
    let last = Math.min(this.firstWhere(endsAfter(end - 1)), this.segments.length - 1);
    while (this.segments[last]?.text === false) last--;
    const from = this.segments[first];
    const to = this.segments[last];
    if (from === undefined || to === undefined || first > last) return range;
    range.setStart(from.node, Math.max(0, start - from.start));
    range.setEnd(to.node, Math.min(lengthOf(to), end - to.start));
    return range;
  }

  anchor(anchor: Anchor): Range | null {
    const found = this.find(anchor);
    return found === null ? null : this.range(found.start, found.end);
  }
}

function lengthOf(segment: Segment): number {
  return segment.text ? (segment.node.nodeValue?.length ?? 0) : 1;
}
