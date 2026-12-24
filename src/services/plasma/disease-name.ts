/**
 * @fileoverview The disease a caller named, among the ones HPA profiled in plasma. A
 * disease it didn't profile is unknown, which isn't the same as unchanged.
 * @module services/plasma/disease-name
 */

import { type McpError, validationError } from '@cyanheads/mcp-ts-core/errors';
import { diseaseNames } from '@/services/index/disease-names.js';
import type { DiseaseReader } from '@/services/index/types.js';
import { couldMean } from '@/services/vocabulary/could-mean.js';
import { resolveName } from '@/services/vocabulary/name-resolver.js';
import type { NameMiss } from '@/services/vocabulary/types.js';

/**
 * @returns the name as the file spells it.
 * @throws {McpError} `unknown_name`, with names that could be meant when there are any.
 */
export function requireDisease(reader: DiseaseReader, value: string): string {
  const match = resolveName(diseaseNames(reader), value);
  if (match.kind === 'hit') return match.entry.value;
  throw notProfiled(match, reader.diseases.length);
}

const anyOne = new Intl.ListFormat('en', { type: 'disjunction' });

function notProfiled({ nearest, note, topic, value }: NameMiss, profiled: number): McpError {
  const near = note ? nearest : nearest.filter((name) => couldMean(value, name));
  const offer = note ?? (near.length > 0 ? `Did you mean ${anyOne.format(near)}?` : undefined);
  const message = [
    `${value} is not among the ${profiled} conditions HPA profiled. This says nothing about whether plasma proteins change in it.`,
    ...(offer ? [offer] : []),
    `hpa_list_reference lists the conditions under topic ${topic}.`,
  ].join(' ');
  return validationError(
    message,
    { reason: 'unknown_name', field: 'disease', value, topic, nearest: near },
    { literals: near },
  );
}
