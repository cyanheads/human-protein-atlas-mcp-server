/**
 * @fileoverview Sentences about the genes a dataset of an expression answer doesn't
 * hold.
 * @module mcp-server/tools/expression/gaps
 */

import { FILE_SOURCES } from '@/services/vocabulary/sources.js';
import type { GeneEntry } from '@/services/vocabulary/types.js';
import type { SourceReading } from './read-expression.js';

const everyOne = new Intl.ListFormat('en', { type: 'conjunction' });

/** Genes named in a sentence. The rest are counted. */
const MAX_NAMED = 5;

/**
 * Genes the separate datasets hold nothing for, or only in part. The live sources
 * need no such sentence: `comparability` says what a missing value means there.
 */
export function describeGaps(
  sources: readonly SourceReading[],
  genes: readonly GeneEntry[],
): string[] {
  return sources
    .filter(({ source }) => FILE_SOURCES.some((file) => file === source))
    .flatMap(({ source, namesTotal, genes: readings }) => {
      const measuredIn = ({ ensemblId }: GeneEntry) => {
        const reading = readings.get(ensemblId);
        return reading?.kind === 'values' ? reading.values.length : 0;
      };
      const absent = genes.filter((gene) => measuredIn(gene) === 0);
      const partial = genes.filter((gene) => measuredIn(gene) > 0 && measuredIn(gene) < namesTotal);
      return [
        ...(absent.length > 0 ? [`${source} does not hold ${listSymbols(absent)}.`] : []),
        ...(partial.length > 0
          ? [
              `${source} covers only some of its tissues for ${listSymbols(partial)}: see measured_in.`,
            ]
          : []),
      ];
    });
}

function listSymbols(genes: readonly GeneEntry[]): string {
  const names = genes.slice(0, MAX_NAMED).map(({ symbol }) => symbol);
  const more = genes.length - names.length;
  return everyOne.format(more > 0 ? [...names, `${more} more`] : names);
}
