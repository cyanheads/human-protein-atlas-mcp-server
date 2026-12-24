/**
 * @fileoverview The diseases of HPA's plasma profiles, with what each was compared to.
 * @module services/reference/disease-topic
 */

import { diseaseNames } from '@/services/index/disease-names.js';
import { useFile } from '@/services/index/index-store.js';
import { type DiseaseEntry, PLASMA_PLATFORMS, PLATFORM_NAMES } from '@/services/index/types.js';
import { withAlias } from '@/services/vocabulary/name-aliases.js';
import type { RequestScope } from '@/services/vocabulary/types.js';
import type { TopicContent } from './reference-entry.js';

/** @throws {McpError} `data_loading` or `data_load_failed`, when the disease file can't be read yet. */
export async function readDiseases(scope: RequestScope): Promise<TopicContent> {
  const reader = await useFile(scope, 'blood_pea_disease_de');
  return {
    entries: reader.diseases.map((disease) => ({
      ...withAlias({ value: disease.name }),
      group: disease.class,
      description: describeControls(disease),
    })),
    lists: [diseaseNames(reader)],
  };
}

/** What the disease was compared with on each platform, as `control` takes it. */
function describeControls({ comparisons }: DiseaseEntry): string {
  const byPlatform = PLASMA_PLATFORMS.flatMap((platform) => {
    const controls = comparisons.flatMap((entry) =>
      entry.platform === platform ? entry.control : [],
    );
    return controls.length > 0 ? `${controls.join(', ')} (${PLATFORM_NAMES[platform]})` : [];
  });
  return `Controls: ${byPlatform.join('; ')}.`;
}
