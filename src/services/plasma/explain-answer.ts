/**
 * @fileoverview Sentences about an answer from the plasma disease profiles: which
 * comparison it is, which genes that leaves out, and why nothing was found.
 * @module services/plasma/explain-answer
 */

import {
  type DiseaseControl,
  type DiseaseGroup,
  type DiseasePage,
  type DiseaseReader,
  PLATFORM_NAMES,
} from '@/services/index/types.js';
import type { GeneEntry, Snapshot } from '@/services/vocabulary/types.js';
import { everyOne } from '@/utils/word-lists.js';
import {
  countChanges,
  type GeneCoverage,
  type PlasmaQuestion,
  sortGenes,
  subjectOf,
} from './comparison.js';

const AGAINST: Readonly<Record<DiseaseControl, string>> = {
  healthy: 'healthy controls',
  class: 'other diseases of its class',
  all_other: 'all other diseases',
};

const OPPOSITE = { up: 'down', down: 'up' } as const;

const count = (number: number) => number.toLocaleString('en-US');

/** A gene by its symbol, with the Ensembl ID beside one that two genes of the question share. */
const nameGene = ({ genes = [] }: PlasmaQuestion, { ensemblId, symbol }: GeneEntry) =>
  genes.some((other) => other.symbol === symbol && other.ensemblId !== ensemblId)
    ? `${symbol} (${ensemblId})`
    : symbol;

/** Every gene: a caller has to know which of theirs a sentence is about. */
const listGenes = (question: PlasmaQuestion, genes: readonly GeneEntry[]) =>
  everyOne.format(genes.map((gene) => nameGene(question, gene)));

const verb = (subjects: readonly unknown[], one: string, several: string) =>
  subjects.length === 1 ? one : several;

/** @param page The rows found, from `offset` on. */
export function explainAnswer(
  reader: DiseaseReader,
  snapshot: Snapshot,
  question: PlasmaQuestion,
  page: DiseasePage,
  offset: number,
): string[] {
  if (question.genes?.length === 0) {
    return ['No entry in genes leads to one gene, so nothing matches.'];
  }
  const missing = describeMissingComparison(reader, question);
  if (missing) return [missing];

  const genes = sortGenes(reader, question);
  return [
    ...(question.isSettled ? describeSettled(reader, question, genes) : []),
    ...describeLeftOut(question, genes),
    ...(page.total === 0
      ? describeNothing(reader, snapshot, question, genes)
      : describeNotPassing(reader, question, genes)),
    ...describeLaterGroups(page, offset),
  ];
}

// ── The comparison ──────────────────────────────────────────────────────

/** For a comparison HPA made for no protein at all. */
function describeMissingComparison(
  { diseases }: DiseaseReader,
  { control, disease, platform }: PlasmaQuestion,
): string | undefined {
  const comparisons = diseases
    .filter(({ name }) => disease === undefined || name === disease)
    .flatMap((entry) => entry.comparisons)
    .filter((entry) => platform === undefined || entry.platform === platform);
  if (comparisons.some((entry) => entry.control === control)) return;
  if (comparisons.length === 0 && platform) {
    return `HPA did not profile ${disease} on ${PLATFORM_NAMES[platform]}. Repeat with platform any.`;
  }
  const lacks =
    platform === 'somascan'
      ? 'SomaScan was compared only with all other diseases.'
      : `HPA has no ${control} comparison for ${disease}.`;
  return `${lacks} Repeat with control all_other.`;
}

/** Which comparison was taken when the caller named none, and what the other one holds. */
function describeSettled(
  reader: DiseaseReader,
  question: PlasmaQuestion,
  { compared }: GeneCoverage,
): string[] {
  const { control, disease, genes, platform } = question;
  if (control === 'healthy') {
    const passing = countChanges(reader, { ...question, control: 'all_other' });
    const rows = genes ? 'row' : 'assay';
    return [
      'control was not given, so these rows compare with healthy people.',
      ...describeHealthyCoverage(reader, question),
      ...(passing > 0
        ? [
            `Against all other diseases, ${count(passing)} ${rows}${passing === 1 ? ' passes' : 's pass'}; repeat with control all_other.`,
          ]
        : []),
    ];
  }
  // Genes that were never measured have no comparison to speak of.
  if (genes && compared.length === 0) return [];
  const hasHealthy = reader.diseases.some(
    ({ comparisons, name }) =>
      name === disease && comparisons.some((entry) => entry.control === 'healthy'),
  );
  const why =
    platform === 'somascan'
      ? 'SomaScan was compared only with all other diseases'
      : `HPA has no healthy comparison for ${disease !== undefined && !hasHealthy ? disease : listGenes(question, compared)}`;
  return [`control was not given. ${why}, so these rows compare with all other diseases.`];
}

function describeHealthyCoverage(reader: DiseaseReader, question: PlasmaQuestion): string[] {
  const { disease, genes } = question;
  if (disease === undefined) {
    const covered = reader.diseases.filter(({ comparisons }) =>
      comparisons.some(({ control }) => control === 'healthy'),
    );
    return [
      `Healthy controls cover ${covered.length} of the ${reader.diseases.length} conditions.`,
    ];
  }
  if (genes) return [];
  const measured = countChanges(reader, { ...question, direction: 'any', maxAdjustedP: 1 });
  return [`Healthy controls cover ${count(measured)} Olink assays.`];
}

// ── The genes ───────────────────────────────────────────────────────────

function describeLeftOut(
  question: PlasmaQuestion,
  { otherControl, otherSubject, unmeasured }: GeneCoverage,
): string[] {
  const { control, disease, platform } = question;
  const sentences: string[] = [];
  if (unmeasured.length > 0) {
    sentences.push(
      `${listGenes(question, unmeasured)} ${verb(unmeasured, 'was', 'were')} not measured in these plasma profiles.`,
    );
  }
  if (otherSubject.length > 0) {
    const where = [
      ...(platform ? [`on ${PLATFORM_NAMES[platform]}`] : []),
      ...(disease === undefined ? [] : [`for ${disease}`]),
    ].join(' ');
    const inputs = [
      ...(platform ? ['platform'] : []),
      ...(disease === undefined ? [] : ['disease']),
    ].join(' or ');
    sentences.push(
      `${listGenes(question, otherSubject)} ${verb(otherSubject, 'was', 'were')} not measured ${where}; repeat without ${inputs} to see where ${verb(otherSubject, 'it was', 'they were')}.`,
    );
  }
  if (otherControl.length > 0) {
    sentences.push(
      `${listGenes(question, otherControl)} ${verb(otherControl, 'has', 'have')} no ${control} comparison; repeat with control all_other.`,
    );
  }
  return sentences;
}

/** For genes that were compared as asked and have no row, beside others that have some. */
function describeNotPassing(
  reader: DiseaseReader,
  question: PlasmaQuestion,
  { compared }: GeneCoverage,
): string[] {
  const { direction, maxAdjustedP } = question;
  const failing = compared.filter(
    (gene) => countChanges(reader, { ...question, genes: [gene] }) === 0,
  );
  if (failing.length === 0) return [];
  const way = direction === 'any' ? '' : ` with direction ${direction}`;
  return [
    `${listGenes(question, failing)} ${verb(failing, 'was', 'were')} measured in this comparison, and no row passed adjusted p ${maxAdjustedP}${way}.`,
  ];
}

// ── Nothing found ───────────────────────────────────────────────────────

/** How close what was measured came to passing. */
function describeNothing(
  reader: DiseaseReader,
  snapshot: Snapshot,
  question: PlasmaQuestion,
  { compared }: GeneCoverage,
): string[] {
  const { control, direction, disease, genes, maxAdjustedP } = question;
  if (genes && compared.length === 0) return [];
  const { closest, comparisons, diseases } = reader.coverage(subjectOf(question), control);
  const measured = comparisons
    .filter((entry) => entry.control === control)
    .reduce((sum, { rows }) => sum + rows, 0);

  const where = disease ?? `${diseases} ${diseases === 1 ? 'disease' : 'diseases'}`;
  const what = genes
    ? `${listGenes(question, compared)} ${verb(compared, 'was', 'were')} measured in ${where}`
    : `${count(measured)} assays were measured in ${where}`;
  const passed = direction === 'any' ? 'passed' : `went ${direction} at`;
  const sentence = `${what} against ${AGAINST[control]}; none ${passed} adjusted p ${maxAdjustedP}.`;

  if (direction !== 'any') {
    const opposite = OPPOSITE[direction];
    const others = countChanges(reader, { ...question, direction: opposite });
    if (others > 0) {
      return [
        `${sentence} ${count(others)} ${others === 1 ? 'row' : 'rows'} went ${opposite}: repeat with direction ${opposite}.`,
      ];
    }
  }
  if (!closest) return [sentence];
  const gene = snapshot.genes.get(closest.ensemblId);
  const name = [
    ...(compared.length === 1 ? [] : [gene ? nameGene(question, gene) : closest.ensemblId]),
    ...(disease === undefined ? [closest.disease] : []),
  ].join(' in ');
  const change = direction === 'any' ? '' : `, with log2 fold change ${closest.log2FoldChange}`;
  return [`${sentence} The closest was ${name ? `${name} at ` : ''}${closest.adjustedP}${change}.`];
}

// ── The page ────────────────────────────────────────────────────────────

/** Platforms and Olink panels are ranked one after the other, so later groups can be pages away. */
function describeLaterGroups({ groups, rows }: DiseasePage, offset: number): string[] {
  if (groups.length < 2 || rows.length === 0) return [];
  const pageEnd = offset + rows.length;
  const unread: { group: DiseaseGroup; start: number }[] = [];
  let start = 0;
  for (const group of groups) {
    if (start >= pageEnd) unread.push({ group, start });
    start += group.total;
  }
  const [first, ...rest] = unread;
  if (!first) return [];
  const rowsOf = ({ panel, platform, total }: DiseaseGroup) => {
    const label = panel ? `${PLATFORM_NAMES[platform]} ${panel}` : PLATFORM_NAMES[platform];
    return `${count(total)} ${label} ${total === 1 ? 'row' : 'rows'}`;
  };
  const jumpTo = ({ group, start: groupStart }: { group: DiseaseGroup; start: number }) =>
    group.platform === 'somascan' ? `platform ${group.platform}` : `offset ${groupStart}`;
  if (rest.length === 0) {
    return [
      `${rowsOf(first.group)} ${first.group.total === 1 ? 'follows' : 'follow'}. Pass ${jumpTo(first)} to start there.`,
    ];
  }
  const parts = unread.map((item) => `${rowsOf(item.group)} (pass ${jumpTo(item)})`);
  return [`Later groups follow: ${everyOne.format(parts)}.`];
}
