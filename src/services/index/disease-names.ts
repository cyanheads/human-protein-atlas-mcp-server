/**
 * @fileoverview The disease names a caller can use, matched like every other name.
 * @module services/index/disease-names
 */

import { withAliases } from '@/services/vocabulary/name-aliases.js';
import { createNameList } from '@/services/vocabulary/name-resolver.js';
import type { NameList } from '@/services/vocabulary/types.js';
import type { DiseaseReader } from './types.js';

export const diseaseNames = ({ diseases }: DiseaseReader): NameList =>
  createNameList(
    'diseases',
    withAliases(diseases.map(({ name }) => name)),
    `${diseases.length} conditions`,
  );
