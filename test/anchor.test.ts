// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PageText, type Quote } from '../lib/anchor';

function page(body: string): Document {
  return new DOMParser().parseFromString(
    `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`,
    'text/html',
  );
}

/** A range from the first character of `from` to the last of `to`, both found in the text nodes. */
function select(doc: Document, from: string, to = from): Range {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  let started = false;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const data = node.nodeValue ?? '';
    if (!started && data.includes(from)) {
      range.setStart(node, data.indexOf(from));
      started = true;
    }
    if (started && data.includes(to)) {
      range.setEnd(node, data.indexOf(to) + to.length);
      return range;
    }
  }
  throw new Error(`No ${from}…${to}`);
}

function firstText(doc: Document, selector: string): Node {
  const text = doc.querySelector(selector)?.firstChild;
  if (!text) throw new Error(`No text in ${selector}`);
  return text;
}

function anchored(doc: Document, quote: Quote): Range {
  const range = PageText.of(doc.body).anchor(quote);
  if (range === null) throw new Error('Not found.');
  return range;
}

function described(doc: Document, range: Range): Quote {
  const quote = PageText.of(doc.body).describe(range);
  if (quote === null) throw new Error('Not described.');
  return quote;
}

function placed(doc: Document, quote: Quote): string | null {
  return PageText.of(doc.body).anchor(quote)?.toString() ?? null;
}

describe('describing a selection', () => {
  it('takes the quote, about 32 characters either side, and positions in the body’s text', () => {
    const doc = page(
      '<p>Before the passage. Water the fig every ten days in summer. After it.</p>',
    );
    const quote = described(doc, select(doc, 'Water the fig every ten days in summer.'));
    expect(quote).toEqual({
      exact: 'Water the fig every ten days in summer.',
      prefix: 'Before the passage. ',
      suffix: ' After it.',
      start: 20,
      end: 59,
    });
    expect(doc.body.textContent.slice(quote.start, quote.end)).toBe(quote.exact);
  });

  it('counts each <br> as one space, and spans elements, lists and links', () => {
    const doc = page(
      '<p>One<br>two <a href="/x">three</a></p><ul><li>four</li><li><em>five</em> six</li></ul>',
    );
    const quote = described(doc, select(doc, 'two', 'five'));
    expect(quote.exact).toBe('two threefourfive');
    expect(quote.prefix).toBe('One ');
    expect(quote.start).toBe(4);
  });

  it('describes a range whose ends are elements, not text', () => {
    const doc = page('<p>alpha</p><p>beta</p><p>gamma</p>');
    const range = doc.createRange();
    range.selectNode(doc.querySelectorAll('p')[1] ?? doc.body);
    expect(described(doc, range)).toMatchObject({ exact: 'beta', start: 5, end: 9 });
  });

  it('leaves out whitespace at either end, and answers nothing for whitespace alone', () => {
    const doc = page('<p>alpha   beta</p>\n\n<p>gamma</p>');
    const text = firstText(doc, 'p');
    const spaced = doc.createRange();
    spaced.setStart(text, 5);
    spaced.setEnd(doc.body, 2);
    expect(described(doc, spaced)).toMatchObject({ exact: 'beta', start: 8, end: 12 });
    const blank = doc.createRange();
    blank.setStart(text, 5);
    blank.setEnd(text, 8);
    expect(PageText.of(doc.body).describe(blank)).toBeNull();
  });

  it('does not cut a character made of two code units at the context’s edge', () => {
    const emoji = '\u{1F600}';
    const doc = page(`<p>${emoji}${'x'.repeat(31)}quote${'y'.repeat(31)}${emoji}</p>`);
    const quote = described(doc, select(doc, 'quote'));
    expect(quote.prefix).toBe('x'.repeat(31));
    expect(quote.suffix).toBe('y'.repeat(31));
    expect(quote.start).toBe(33);
  });
});

describe('anchoring a quote', () => {
  it('places it at its position when the text there is the quote', () => {
    const doc = page('<p>The same words. The same words. The same words.</p>');
    const range = select(doc, 'The same words.');
    range.setStart(range.startContainer, 16);
    range.setEnd(range.startContainer, 31);
    const quote = described(doc, range);
    const found = PageText.of(doc.body).find(quote);
    expect(found).toEqual({ start: 16, end: 31 });
  });

  it('tells one of several repeated passages from the others by its context', () => {
    const doc = page('<p>First: repeat me. Second: repeat me. Third: repeat me.</p>');
    const text = firstText(doc, 'p');
    const range = doc.createRange();
    range.setStart(text, 26);
    range.setEnd(text, 35);
    const quote = described(doc, range);
    expect(quote.exact).toBe('repeat me');
    const edited = page('<p>Added. First: repeat me. Second: repeat me. Third: repeat me.</p>');
    expect(PageText.of(edited.body).find(quote)).toEqual({ start: 33, end: 42 });
    expect(edited.body.textContent.slice(25, 42)).toBe('Second: repeat me');
  });

  it('counts text the page never shows, but never finds a quote there', () => {
    const quote = { exact: 'arrive rested', prefix: '', suffix: '' };
    const doc = page(
      '<script>const words = "arrive rested";</script><style>p::after { content: "arrive rested"; }</style>' +
        '<p>They want to arrive rested.</p>',
    );
    expect(doc.body.textContent.indexOf('arrive rested')).toBe(15);
    const shown = doc.body.textContent.lastIndexOf('arrive rested');
    expect(PageText.of(doc.body).find(quote)).toEqual({ start: shown, end: shown + 13 });
    expect(PageText.of(doc.body).find({ ...quote, start: 15 })).toEqual({
      start: shown,
      end: shown + 13,
    });
    expect(PageText.of(page('<script>"arrive rested"</script>').body).find(quote)).toBeNull();
  });

  it('finds it across text nodes and elements, and gives back a range of the passage', () => {
    const doc = page('<p>Start <b>bold <i>both</i></b> end</p>');
    const quote = described(doc, select(doc, 'bold', 'end'));
    expect(quote.exact).toBe('bold both end');
    const again = page('<p>Start <b>bold <i>both</i></b> end</p>');
    const range = anchored(again, quote);
    expect(range.toString()).toBe('bold both end');
    expect(range.startContainer.nodeValue).toBe('bold ');
    expect(range.endContainer.nodeValue).toBe(' end');
  });

  it('gives back a range that starts and ends beside a <br> without taking it', () => {
    const doc = page('<p>one<br>two<br>three</p>');
    const range = PageText.of(doc.body).range(3, 8);
    expect(range.toString()).toBe('two');
    const quote = described(doc, select(doc, 'two'));
    expect(PageText.of(doc.body).range(quote.start, quote.end).toString()).toBe('two');
  });

  it('finds a quote after whitespace and <br> on the page changed', () => {
    const doc = page('<p>The first line<br>and the second line of the poem.</p>');
    const quote = described(doc, select(doc, 'The first line', 'second line'));
    expect(quote.exact).toBe('The first line and the second line');
    const changed = page('<p>The first line\nand the second line of the poem.</p>');
    expect(placed(changed, quote)).toBe('The first line\nand the second line');
  });

  it('finds it when the text after it was edited, removed or moved', () => {
    const original =
      '<p>Gardening notes. Water the fig every ten days in summer. In winter, once a month is enough.</p>';
    const doc = page(original);
    const quote = described(doc, select(doc, 'Water the fig every ten days in summer.'));
    const edited = page(
      '<p>Gardening notes. Water the fig every ten days in summer. In cold months, less.</p>',
    );
    expect(placed(edited, quote)).toBe('Water the fig every ten days in summer.');
    const removed = page('<p>Gardening notes. Water the fig every ten days in summer.</p>');
    expect(placed(removed, quote)).toBe('Water the fig every ten days in summer.');
    const moved = page(
      `<p>${'A new introduction. '.repeat(20)}</p><p>In winter, once a month is enough. Gardening notes. Water the fig every ten days in summer.</p>`,
    );
    expect(placed(moved, quote)).toBe('Water the fig every ten days in summer.');
  });

  it('finds a quote with a few words changed', () => {
    const doc = page(
      '<p>Gardening notes. Water the fig every ten days in summer. In winter, once a month.</p>',
    );
    const quote = described(doc, select(doc, 'Water the fig every ten days in summer.'));
    const typo = page(
      '<p>Gardening notes. Water the fig tree every ten days in summer. In winter, once a month.</p>',
    );
    expect(placed(typo, quote)).toBe('Water the fig tree every ten days in summer.');
  });

  it('answers not found rather than a poor match', () => {
    const doc = page('<p>Gardening notes. Water the fig every ten days in summer. In winter.</p>');
    const quote = described(doc, select(doc, 'Water the fig every ten days in summer.'));
    expect(
      placed(page('<p>A page about something else entirely, with other words.</p>'), quote),
    ).toBeNull();
    expect(PageText.of(page('<p></p>').body).find(quote)).toBeNull();
  });

  it('answers not found for a short quote whose paragraph was removed, never a near spelling', () => {
    const original =
      '<p>Keep the soil moist and water it weekly in the warm months.</p><p>The new owner keeps a garden.</p>';
    const doc = page(original);
    const quote = described(doc, select(doc, 'water'));
    expect(placed(page('<p>The new owner keeps a garden.</p>'), quote)).toBeNull();
    expect(
      placed(page('<p>Keep it moist, and later the new owner keeps a garden.</p>'), quote),
    ).toBeNull();
  });

  it('answers not found for a short, common quote found far away in unrelated words', () => {
    const filler = '<p>Some other paragraph about the weather and nothing more.</p>'.repeat(40);
    const doc = page(
      `<p>Once the sale closes, the owner pays the agent within a month.</p>${filler}`,
    );
    const quote = described(doc, select(doc, 'the owner'));
    const removed = `${filler}<p>Call the owner when the boiler stops working.</p>`;
    expect(placed(page(removed), quote)).toBeNull();
  });

  it('finds a short quote far away when its words around it still agree', () => {
    const doc = page('<p>Once the sale closes, the owner pays the agent within a month.</p>');
    const quote = described(doc, select(doc, 'the owner'));
    const moved = page(
      `${'<p>A new paragraph about the weather.</p>'.repeat(40)}<p>Once the sale closes, the owner pays the agent within a month.</p>`,
    );
    expect(placed(moved, quote)).toBe('the owner');
  });

  it('finds a short quote at its place when the words around it changed', () => {
    const doc = page('<p>Once the sale closes, the owner pays the agent within a month.</p>');
    const quote = described(doc, select(doc, 'the owner'));
    expect(placed(page('<p>When everything is signed, the owner sends a cheque.</p>'), quote)).toBe(
      'the owner',
    );
  });

  it('answers not found for a quote with more than about one error in eight characters', () => {
    const doc = page('<p>Gardening notes. Water the fig every ten days in summer. In winter.</p>');
    const quote = described(doc, select(doc, 'Water the fig every ten days in summer.'));
    const rewritten = page(
      '<p>Gardening notes. Water your old fig tree each ten days in summer. In winter.</p>',
    );
    expect(placed(rewritten, quote)).toBeNull();
  });

  it('needs the words around an inexact quote to agree', () => {
    const doc = page('<p>Gardening notes. Water the fig every ten days in summer. In winter.</p>');
    const quote = described(doc, select(doc, 'Water the fig every ten days in summer.'));
    const oneSideKept = page(
      '<p>My gardening notes! Water the fig every ten day in summer. Something else now.</p>',
    );
    expect(placed(oneSideKept, quote)).toBe('Water the fig every ten day in summer.');
    const elsewhere = page(
      '<p>Unrelated words go here first. Water the fig every ten day in summer! More unrelated text.</p>',
    );
    expect(placed(elsewhere, quote)).toBeNull();
  });

  it('finds a very long passage on a long article', () => {
    const paragraphs = Array.from(
      { length: 2_000 },
      (_, n) => `<p>Paragraph ${String(n)} says something about item ${String(n * 7)}.</p>`,
    ).join('');
    const doc = page(paragraphs);
    const range = select(doc, 'Paragraph 900 ', 'item 9100.');
    const quote = described(doc, range);
    expect(quote.exact.length).toBeGreaterThan(15_000);
    const edited = page(
      `<p>A new first paragraph.</p>${paragraphs.replace('item 6993', 'item 7000')}`,
    );
    const found = anchored(edited, quote).toString();
    expect(found.startsWith('Paragraph 900 ')).toBe(true);
    expect(found.endsWith('item 9100.')).toBe(true);
  });

  it('reads a position Marfa holds as text, and anchors without one', () => {
    const doc = page('<p>Before. The quote. After.</p>');
    const text = PageText.of(doc.body);
    expect(text.find({ exact: 'The quote.', prefix: 'Before. ', suffix: ' After.' })).toEqual({
      start: 8,
      end: 18,
    });
  });
});
