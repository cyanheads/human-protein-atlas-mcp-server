/**
 * @fileoverview One question to the plasma disease profiles: which comparison group
 * it is asked under, and which of its genes that comparison doesn't have.
 * @module services/plasma/comparison
 */

import type {
  DiseaseControl,
  DiseasePage,
  DiseaseQuery,
  DiseaseReader,
  DiseaseSort,
  DiseaseSubject,
  MinPlatforms,
  PlasmaPlatform,
} from '@/services/index/types.js';
import type { GeneEntry } from '@/services/vocabulary/types.js';

export interface MultiPlatformQuestion {
  readonly direction: DiseaseQuery['direction'];
  /** As the file spells it. */
  readonly disease: string;
  /** Empty for a list that led to no gene, which matches nothing. */
  readonly genes?: readonly GeneEntry[] | undefined;
  readonly minPlatforms: MinPlatforms;
}

export interface PlasmaRequest {
  /** Undefined to have it settled. */
  readonly control?: DiseaseControl | undefined;
  readonly direction: DiseaseQuery['direction'];
  /** As the file spells it. */
  readonly disease?: string | undefined;
  /** Empty for a list that led to no gene, which matches nothing. */
  readonly genes?: readonly GeneEntry[] | undefined;
  readonly maxAdjustedP?: number | undefined;
  readonly platform?: PlasmaPlatform | undefined;
  readonly sort?: DiseaseSort | undefined;
}

/** A request with its one comparison. */
export interface PlasmaQuestion extends PlasmaRequest {
  readonly control: DiseaseControl;
  /** The caller named no control. */
  readonly isSettled: boolean;
}

/** What a request is about, whatever its control, direction, and p. */
export const subjectOf = ({ disease, genes, platform }: PlasmaRequest): DiseaseSubject => ({
  disease,
  ensemblIds: genes?.map(({ ensemblId }) => ensemblId),
  platform,
});

/**
 * Healthy people when any row of the request was compared with them, else all other
 * diseases. Direction and p play no part: they would change the comparison unseen.
 */
export function settleControl(reader: DiseaseReader, request: PlasmaRequest): PlasmaQuestion {
  const { control } = request;
  if (control) return { ...request, control, isSettled: false };
  const hasHealthy = reader.hasControl(subjectOf(request), 'healthy');
  return { ...request, control: hasHealthy ? 'healthy' : 'all_other', isSettled: true };
}

/** One page of the rows that answer a question. */
export const findChanges = (
  reader: DiseaseReader,
  question: PlasmaQuestion,
  { limit, offset }: Pick<DiseaseQuery, 'limit' | 'offset'>,
): DiseasePage => {
  const { control, direction, maxAdjustedP, sort } = question;
  return reader.search({
    ...subjectOf(question),
    control,
    direction,
    maxAdjustedP,
    sort,
    limit,
    offset,
  });
};

/** How many rows answer a question. */
export const countChanges = (reader: DiseaseReader, question: PlasmaQuestion): number =>
  findChanges(reader, question, { limit: 0, offset: 0 }).total;

/** The genes of a question, by how far the profiles cover them. */
export interface GeneCoverage {
  /** Compared as asked, though no row need have passed. */
  readonly compared: readonly GeneEntry[];
  /** Measured for the disease and platform, and compared with another group only. */
  readonly otherControl: readonly GeneEntry[];
  /** Measured, and not for this disease or not on this platform. */
  readonly otherSubject: readonly GeneEntry[];
  readonly unmeasured: readonly GeneEntry[];
}

export function sortGenes(reader: DiseaseReader, question: PlasmaQuestion): GeneCoverage {
  const { control, disease, genes = [], platform } = question;
  // Every assay was compared with all other diseases, whatever else it was compared with.
  const groups = Map.groupBy(genes, ({ ensemblId }): keyof GeneCoverage => {
    const ensemblIds = [ensemblId];
    if (reader.hasControl({ disease, ensemblIds, platform }, control)) return 'compared';
    if (reader.hasControl({ disease, ensemblIds, platform }, 'all_other')) return 'otherControl';
    return reader.hasControl({ ensemblIds }, 'all_other') ? 'otherSubject' : 'unmeasured';
  });
  return {
    compared: groups.get('compared') ?? [],
    otherControl: groups.get('otherControl') ?? [],
    otherSubject: groups.get('otherSubject') ?? [],
    unmeasured: groups.get('unmeasured') ?? [],
  };
}
