/**
 * @fileoverview Tests for the Markdown of `content[]`: text reads as it was written,
 * whatever it looks like, and what has no value isn't there.
 * @module tests/shared/render.test
 */

import { describe, expect, it } from 'vitest';
import { facts, heading, link, sections, table, text, titled } from '@/mcp-server/shared/render.js';

/** Text beside how it has to stand in Markdown to read the same. */
const AWKWARD: readonly (readonly [written: string, markdown: string])[] = [
  ['*bold* _em_ `code` ~~gone~~', '\\*bold\\* \\_em\\_ \\`code\\` \\~\\~gone\\~\\~'],
  ['<b>x</b> &amp; <script>', '\\<b>x\\</b> \\&amp; \\<script>'],
  ['HLA-A | HLA-B', 'HLA-A \\| HLA-B'],
  ['[here](http://x.y) ![i](u)', '\\[here\\](http://x.y) !\\[i\\](u)'],
  ['# no heading', '\\# no heading'],
  ['1. no list', '1\\. no list'],
  ['- no list', '\\- no list'],
  [' at the edges ', '&#32;at the edges&#32;'],
  ['Sjögren 中 😀', 'Sjögren 中 😀'],
];

describe('text', () => {
  it.each(AWKWARD)('%j reads as it was written', (written, markdown) => {
    expect(text(written)).toBe(markdown);
  });

  it('keeps its line breaks, and no line starts a block', () => {
    expect(text('one\n## two\r\n| three |')).toBe('one\\\n\\## two\\\n\\| three \\|');
  });
});

describe('a line of facts', () => {
  it('labels each value, by its type', () => {
    expect(
      facts(
        ['Class', 'Tissue enriched'],
        ['Score', 0],
        ['Mean', 1.5],
        ['Held', false],
        ['Read', true],
      ),
    ).toBe(
      '**Class:** Tissue enriched · **Score:** 0 · **Mean:** 1.5 · **Held:** no · **Read:** yes',
    );
  });

  it('joins a list', () => {
    expect(facts(['Datasets', ['intact', 'a|b', '*c*']], ['Years', [2015, 2017]])).toBe(
      '**Datasets:** intact; a\\|b; \\*c\\* · **Years:** 2015; 2017',
    );
  });

  it('leaves out what has no value', () => {
    expect(facts(['A', undefined], ['B', ''], ['C', []], ['D', 'd'])).toBe('**D:** d');
    expect(facts(['A', undefined], ['B', ''])).toBeUndefined();
    expect(facts()).toBeUndefined();
  });

  it.each(AWKWARD)('holds %j as it was written', (written, markdown) => {
    expect(facts(['Name', written])).toBe(`**Name:** ${markdown}`);
  });

  it('stays one paragraph with a line break in a value', () => {
    expect(facts(['Note', 'one\n\n# two'])).toBe('**Note:** one\\\n\\\n\\# two');
  });
});

describe('a heading', () => {
  it.each(AWKWARD)('holds %j as it was written', (written, markdown) => {
    expect(heading(3, written)).toBe(`### ${markdown}`);
  });

  it('stays on one line', () => {
    expect(heading(2, 'one\r\n  two\n\nthree')).toBe('## one two three');
  });

  it('keeps a number sign at its end', () => {
    expect(heading(4, 'sample #')).toBe('#### sample \\#');
  });

  it('comes with what stands under it, or not at all', () => {
    expect(titled(2, 'A & B', 'Body.')).toBe('## A & B\n\nBody.');
    expect(titled(2, 'A', undefined)).toBeUndefined();
    expect(titled(2, 'A', '')).toBeUndefined();
  });
});

describe('a table', () => {
  it('has a row for each, with each cell as it was written', () => {
    const rows = AWKWARD.map(([written], place) => [place, written]);
    expect(table(['No.', 'Name'], rows)?.split('\n')).toEqual([
      '| No. | Name |',
      '| :-- | :-- |',
      ...AWKWARD.map(([, markdown], place) => `| ${place} | ${markdown} |`),
    ]);
  });

  it('leaves out a column that is blank in every row', () => {
    expect(
      table(
        ['A', 'B', 'C', 'D'],
        [
          [1, undefined, '', undefined],
          [2, '', [], 0],
        ],
      ),
    ).toBe('| A | D |\n| :-- | :-- |\n| 1 |  |\n| 2 | 0 |');
  });

  it('keeps a column that has only zero or no', () => {
    expect(table(['A', 'B', 'C'], [['x', 0, false]])).toBe(
      '| A | B | C |\n| :-- | :-- | :-- |\n| x | 0 | no |',
    );
  });

  it('is undefined without rows', () => {
    expect(table(['A'], [])).toBeUndefined();
  });

  it('keeps a row on its line when a value has line breaks', () => {
    expect(table(['A', 'B'], [['one\r\n  two\n\n| three', 'end']])).toBe(
      '| A | B |\n| :-- | :-- |\n| one two \\| three | end |',
    );
  });

  it('keeps a row on its line when a value of a list has line breaks', () => {
    expect(table(['A', 'B'], [[['one\ntwo', 'three|four'], 'end']])).toBe(
      '| A | B |\n| :-- | :-- |\n| one two; three\\|four | end |',
    );
  });

  it('keeps a row on its line when the label of a link has line breaks', () => {
    expect(table(['A', 'B'], [[link('one\ntwo', 'https://x.y/'), 'end']])).toBe(
      '| A | B |\n| :-- | :-- |\n| [one two](<https://x.y/>) | end |',
    );
  });
});

describe('a link', () => {
  it('holds its label as it was written', () => {
    expect(link('[a] | *b*', 'https://v26.proteinatlas.org/x_(y)').markdown).toBe(
      '[\\[a\\] \\| \\*b\\*](<https://v26.proteinatlas.org/x_(y)>)',
    );
  });

  it('is only text when the address is not one of the web', () => {
    expect(link('run', 'javascript:alert(1)').markdown).toBe('run (javascript:alert(1))');
  });

  it('is not escaped again in a table or a line of facts', () => {
    const page = link('TP53', 'https://v26.proteinatlas.org/');
    expect(facts(['Gene', page])).toBe('**Gene:** [TP53](<https://v26.proteinatlas.org/>)');
    expect(table(['Gene'], [[page]])).toContain('| [TP53](<https://v26.proteinatlas.org/>) |');
  });
});

describe('sections', () => {
  it('are the parts that exist, with a blank line between', () => {
    expect(sections('one', undefined, '', 'two')).toBe('one\n\ntwo');
    expect(sections(undefined, '')).toBe('');
  });
});
