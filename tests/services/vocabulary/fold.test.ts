/**
 * @fileoverview Tests for the form names are compared in, their words, and the
 * distance between two spellings.
 * @module tests/services/vocabulary/fold.test
 */

import { describe, expect, it } from 'vitest';
import { editDistance } from '@/services/vocabulary/edit-distance.js';
import { fold, foldWords, splitWords } from '@/services/vocabulary/fold.js';

describe('the folded form', () => {
  it.each([
    ['T cells', 'tcells'],
    ['T-cells', 'tcells'],
    // Non-breaking hyphen, en dash, em dash, minus sign.
    ['t\u2011cells', 'tcells'],
    ['T\u2013cells', 'tcells'],
    ['T\u2014cells', 'tcells'],
    ['T\u2212cells', 'tcells'],
    // Non-breaking space, zero-width space.
    ['T\u00a0cells', 'tcells'],
    ['T\u200bcells', 'tcells'],
    ['PVALB+ excitatory neurons', 'pvalb+excitatoryneurons'],
    ['  >10 ', '10'],
  ])('of %j is %j', (text, folded) => {
    expect(fold(text)).toBe(folded);
  });

  it.each([
    ['one character', 'M\u00fcller glia', 'Sj\u00f6gren\u2019s syndrome'],
    ['a letter and a mark', 'Mu\u0308ller glia', "Sjo\u0308gren's syndrome"],
    ['no accent', 'Muller glia', 'Sjogrens syndrome'],
  ])('is the same for an accent written as %s', (_, glia, syndrome) => {
    expect(fold(glia)).toBe('mullerglia');
    expect(fold(syndrome)).toBe('sjogrenssyndrome');
  });

  it.each([
    ['IFN-\u03b3', 'ifngamma'],
    ['TGF-\u03b21', 'tgfbeta1'],
    ['\u0391-synuclein', 'alphasynuclein'],
    // The micro sign, which NFKD reads as the Greek letter.
    ['\u00b5-opioid receptor', 'muopioidreceptor'],
  ])('spells out the Greek letter of %j', (text, folded) => {
    expect(fold(text)).toBe(folded);
  });

  it.each(['', '   ', '\u2014', '\u201c\u201d'])('of %j is empty', (text) => {
    expect(fold(text)).toBe('');
  });
});

describe('the words of a name', () => {
  it('are folded one by one, and keep their order and their plural', () => {
    expect(splitWords('Pancreatic islet cells')).toEqual(['pancreatic', 'islet', 'cells']);
    expect(splitWords('Midbrain\u2013hindbrain inhibitory neurons')).toEqual([
      'midbrain',
      'hindbrain',
      'inhibitory',
      'neurons',
    ]);
  });

  it('are not split at an accent written as its own mark', () => {
    expect(splitWords('Mu\u0308ller glia')).toEqual(['muller', 'glia']);
  });

  it('keep a plus sign, and nothing else that is no letter or digit', () => {
    expect(splitWords('PVALB+ (excitatory), \u03b2-cells')).toEqual([
      'pvalb+',
      'excitatory',
      'beta',
      'cells',
    ]);
  });

  it.each(['', '  ', '\u2013 / \u2014'])('are none in %j', (text) => {
    expect(splitWords(text)).toEqual([]);
  });

  it('are compared in the singular, except where one letter would be left', () => {
    expect(foldWords('T-cells of islets')).toEqual(['t', 'cell', 'of', 'islet']);
    expect(foldWords('S as is')).toEqual(['s', 'as', 'is']);
  });
});

describe('the distance between two spellings', () => {
  it.each([
    ['liver', 'liver', 0],
    ['liver', 'livr', 1],
    ['liver', 'livers', 1],
    ['liver', 'lever', 1],
    // Two letters swapped are two substitutions.
    ['liver', 'livre', 2],
    ['kitten', 'sitting', 3],
    ['', 'abc', 3],
  ])('from %j to %j is %i', (a, b, distance) => {
    expect(editDistance(a, b, 3)).toBe(distance);
    expect(editDistance(b, a, 3)).toBe(distance);
  });

  it('is not given beyond the most edits asked for', () => {
    expect(editDistance('kitten', 'sitting', 2)).toBeUndefined();
    expect(editDistance('abc', 'xyz', 2)).toBeUndefined();
    expect(editDistance('liver', 'li', 2)).toBeUndefined();
    expect(editDistance('liver', 'livre', 1)).toBeUndefined();
  });
});
