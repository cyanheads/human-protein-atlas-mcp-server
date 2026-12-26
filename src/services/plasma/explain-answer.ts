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
  type MultiPlatformPage,
  PLATFORM_NAMES,
} from '@/services/index/types.js';
import type { GeneEntry, Snapshot } from '@/services/vocabulary/types.js';
import { everyOne } from '@/utils/word-lists.js';
import {
  countChanges,
  type GeneCoverage,
  type MultiPlatformQuestion,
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
    ...(question.sort === 'importance' && question.maxAdjustedP === undefined
      ? ['sort is importance without max_adjusted_p, so no adjusted p cutoff was applied.']
      : []),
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
    const otherLine =
      passing > 0
        ? question.sort === 'importance' &&
          question.maxAdjustedP === undefined &&
          question.direction === 'any'
          ? [
              `Against all other diseases, ${count(passing)} ${rows}${passing === 1 ? ' has' : 's have'} published model importance; repeat with control all_other.`,
            ]
          : [
              `Against all other diseases, ${count(passing)} ${rows}${passing === 1 ? ' passes' : 's pass'}; repeat with control all_other.`,
            ]
        : [];
    return [
      'control was not given, so these rows compare with healthy people.',
      ...describeHealthyCoverage(reader, question),
      ...otherLine,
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
  const measured = countChanges(reader, {
    ...question,
    direction: 'any',
    maxAdjustedP: 1,
    sort: 'fold_change',
  });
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
  const { direction, maxAdjustedP, sort } = question;
  const failing = compared.filter(
    (gene) => countChanges(reader, { ...question, genes: [gene] }) === 0,
  );
  if (failing.length === 0) return [];
  if (sort === 'importance') {
    const noImportance: GeneEntry[] = [];
    const filteredOut: GeneEntry[] = [];
    for (const gene of failing) {
      const hasImportance =
        countChanges(reader, {
          ...question,
          genes: [gene],
          direction: 'any',
          maxAdjustedP: undefined,
        }) > 0;
      (hasImportance ? filteredOut : noImportance).push(gene);
    }
    const sentences: string[] = [];
    if (noImportance.length > 0) {
      sentences.push(
        `${listGenes(question, noImportance)} ${verb(noImportance, 'was', 'were')} measured in this comparison, and ${verb(noImportance, 'has', 'have')} no published model importance.`,
      );
    }
    if (filteredOut.length > 0) {
      const criterion =
        maxAdjustedP !== undefined && direction !== 'any'
          ? `passed adjusted p ${maxAdjustedP} with direction ${direction}`
          : maxAdjustedP !== undefined
            ? `passed adjusted p ${maxAdjustedP}`
            : `went ${direction}`;
      sentences.push(
        `${listGenes(question, filteredOut)} ${verb(filteredOut, 'was', 'were')} measured in this comparison, and no row with model importance ${criterion}.`,
      );
    }
    return sentences;
  }
  const way = direction === 'any' ? '' : ` with direction ${direction}`;
  const cutoff = maxAdjustedP === undefined ? '' : ` adjusted p ${maxAdjustedP}`;
  return [
    `${listGenes(question, failing)} ${verb(failing, 'was', 'were')} measured in this comparison, and no row passed${cutoff}${way}.`,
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
  const { control, direction, disease, genes, maxAdjustedP, sort } = question;
  if (genes && compared.length === 0) return [];
  const { closest, comparisons, diseases } = reader.coverage(subjectOf(question), control);
  const measured = comparisons
    .filter((entry) => entry.control === control)
    .reduce((sum, { rows }) => sum + rows, 0);

  const where = disease ?? `${diseases} ${diseases === 1 ? 'disease' : 'diseases'}`;
  const what = genes
    ? `${listGenes(question, compared)} ${verb(compared, 'was', 'were')} measured in ${where}`
    : `${count(measured)} assays were measured in ${where}`;

  if (sort === 'importance') {
    const withImportance = countChanges(reader, {
      ...question,
      direction: 'any',
      maxAdjustedP: undefined,
    });
    if (withImportance === 0) {
      return [`${what} against ${AGAINST[control]}; none had published model importance.`];
    }
    const criterion =
      maxAdjustedP !== undefined && direction !== 'any'
        ? `went ${direction} at adjusted p ${maxAdjustedP}`
        : maxAdjustedP !== undefined
          ? `passed adjusted p ${maxAdjustedP}`
          : `went ${direction}`;
    const sentence = `${what} against ${AGAINST[control]}; none with published model importance ${criterion}.`;
    if (direction !== 'any') {
      const opposite = OPPOSITE[direction];
      const others = countChanges(reader, { ...question, direction: opposite });
      if (others > 0) {
        return [
          `${sentence} ${count(others)} ${others === 1 ? 'row' : 'rows'} went ${opposite}: repeat with direction ${opposite}.`,
        ];
      }
    }
    if (maxAdjustedP !== undefined) {
      if (direction !== 'any') {
        const sameDir = countChanges(reader, { ...question, maxAdjustedP: undefined });
        if (sameDir > 0) {
          return [
            `${sentence} ${count(sameDir)} ${sameDir === 1 ? 'row' : 'rows'} went ${direction} without an adjusted p cutoff; repeat without max_adjusted_p.`,
          ];
        }
      }
      return [
        `${sentence} ${count(withImportance)} ${withImportance === 1 ? 'row has' : 'rows have'} published model importance; repeat without ${direction !== 'any' ? 'direction or ' : ''}max_adjusted_p.`,
      ];
    }
    return [sentence];
  }

  const passed = direction === 'any' ? 'passed' : `went ${direction} at`;
  const cutoff = maxAdjustedP === undefined ? '' : ` adjusted p ${maxAdjustedP}`;
  const sentence = `${what} against ${AGAINST[control]}; none ${passed}${cutoff}.`;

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

// ── Cross-platform agreement (`min_platforms`) ──────────────────────────

/** Sentences about a `min_platforms` answer: profiled technologies, left-out genes, and zero hits. */
export function explainMultiPlatformAnswer(
  reader: DiseaseReader,
  question: MultiPlatformQuestion,
  page: MultiPlatformPage,
): string[] {
  const { direction, disease, genes, minPlatforms } = question;
  if (genes?.length === 0) {
    return ['No entry in genes leads to one gene, so nothing matches.'];
  }
  const { profiledTechnologies } = page;
  if (profiledTechnologies.length < minPlatforms) {
    if (profiledTechnologies.length === 0) {
      return [
        `HPA has no all_other profiles on Olink Explore 1536, Olink Explore HT, or SomaScan for ${disease}.`,
      ];
    }
    if (profiledTechnologies.length === 1) {
      return [
        `HPA profiled ${disease} on 1 technology (${profiledTechnologies[0]}), so min_platforms ${minPlatforms} cannot match.`,
      ];
    }
    return [
      `HPA profiled ${disease} on ${profiledTechnologies.length} technologies (${everyOne.format(profiledTechnologies)}), so min_platforms ${minPlatforms} cannot match. Repeat with min_platforms 2.`,
    ];
  }

  const asPlasma: PlasmaQuestion = {
    control: 'all_other',
    direction,
    disease,
    genes,
    isSettled: false,
  };
  const coverage = sortGenes(reader, asPlasma);
  const sentences = [...describeLeftOut(asPlasma, coverage)];
  if (genes && coverage.compared.length === 0) return sentences;

  const ensemblIds = genes?.map(({ ensemblId }) => ensemblId);
  const countMatches = (overrides: {
    direction?: MultiPlatformQuestion['direction'];
    ensemblIds?: readonly string[] | undefined;
    minPlatforms?: MultiPlatformQuestion['minPlatforms'];
  }) =>
    reader.searchByPlatforms({
      disease,
      ensemblIds,
      direction,
      minPlatforms,
      limit: 0,
      offset: 0,
      ...overrides,
    }).total;

  if (page.total === 0) {
    const way = direction === 'any' ? '' : ` going ${direction}`;
    const base =
      minPlatforms === 3
        ? `No protein agreed across all 3 technologies${way} in ${disease} (adjusted p < 0.05 and |log2 fold change| >= 0.5).`
        : `No protein agreed across at least ${minPlatforms} technologies${way} in ${disease} (adjusted p < 0.05 and |log2 fold change| >= 0.5).`;
    if (direction !== 'any') {
      const opposite = OPPOSITE[direction];
      const others = countMatches({ direction: opposite });
      if (others > 0) {
        sentences.push(
          `${base} ${count(others)} ${others === 1 ? 'protein' : 'proteins'} went ${opposite}: repeat with direction ${opposite}.`,
        );
        return sentences;
      }
    }
    if (minPlatforms === 3) {
      const atTwo = countMatches({ minPlatforms: 2 });
      if (atTwo > 0) {
        sentences.push(
          `${base} ${count(atTwo)} ${atTwo === 1 ? 'protein agrees' : 'proteins agree'} across 2 technologies: repeat with min_platforms 2.`,
        );
        return sentences;
      }
    }
    sentences.push(base);
    return sentences;
  }

  if (coverage.compared.length > 0) {
    const failing = coverage.compared.filter(
      (gene) => countMatches({ ensemblIds: [gene.ensemblId] }) === 0,
    );
    if (failing.length > 0) {
      const way = direction === 'any' ? '' : ` with direction ${direction}`;
      sentences.push(
        `${listGenes(asPlasma, failing)} ${verb(failing, 'was', 'were')} measured in this comparison, and did not agree across at least ${minPlatforms} technologies${way} (adjusted p < 0.05 and |log2 fold change| >= 0.5).`,
      );
    }
  }
  return sentences;
}
