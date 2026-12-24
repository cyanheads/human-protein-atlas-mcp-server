/**
 * @fileoverview The groups HPA classes some tissues and cell types under, written
 * by hand because no page or file lists their members.
 * @module services/vocabulary/class-groups
 */

import type { Source } from './sources.js';

/** One group of a source's class list. */
export interface ClassGroup {
  /** As the class list spells it. */
  readonly group: string;
  /** Names of the source's values, as shown. */
  readonly members: readonly string[];
  /**
   * The members have classes of their own in a second search field, so naming one
   * selects it and not the group.
   */
  readonly membersHaveClasses?: true;
}

/**
 * A group's value is the highest of its members. The brain cell type groups were
 * read off that rule in release 26.0: a group's published value is that of a single
 * neuron type for 1,670 genes, and each neuron type turned up under one group only.
 */
export const CLASS_GROUPS: Readonly<Partial<Record<Source, readonly ClassGroup[]>>> = {
  tissue_rna: [
    { group: 'Intestine', members: ['colon', 'duodenum', 'rectum', 'small intestine'] },
    {
      group: 'Lymphoid tissue',
      members: ['appendix', 'lymph node', 'spleen', 'thymus', 'tonsil'],
    },
    {
      group: 'Brain',
      members: [
        'amygdala',
        'basal ganglia',
        'cerebellum',
        'cerebral cortex',
        'hippocampal formation',
        'hypothalamus',
        'midbrain',
        'spinal cord',
      ],
    },
  ],
  tissue_protein_ms: [
    { group: 'Intestine', members: ['colon', 'duodenum', 'ileum', 'jejunum'] },
    { group: 'Lymphoid tissue', members: ['lymph node', 'spleen'] },
  ],
  cell_type_protein_ms: [
    { group: 'Alveolar cell types', members: ['Alveolar cells type 1', 'Alveolar cells type 2'] },
    { group: 'T-cells', members: ['CD4 T-cells', 'CD8 T-cells'] },
    { group: 'Fallopian tube cells', members: ['Ciliated cells', 'Secretory cells'] },
  ],
  brain_cell_type_rna: [
    {
      group: 'Excitatory',
      membersHaveClasses: true,
      members: [
        'Brainstem VGLUT2+ Excitatory',
        'CA1-3 Excitatory',
        'CA4 Excitatory',
        'Cerebellar granular cells',
        'Dentate gyrus excitatory',
        'Forebrain Excitatory',
        'Forebrain projection neurons',
        'Hypothalamic VGLUT2+ neurons',
        'Lower rhombic lip-derived neurons',
        'Other Excitatory neurons',
        'PVALB+ excitatory neurons',
        'Spinal peptidergic excitatory neurons',
        'Subcortical VGLUT2+ excitatory',
        'Thalamic projection neurons',
        'Upper rhombic lip-derived neurons',
      ],
    },
    {
      group: 'Inhibitory',
      membersHaveClasses: true,
      members: [
        'Cerebellar Purkinje cells',
        'CGE derived Interneurons',
        'LAMP5+ glycinergic inhibitory',
        'Medium Spiny Neurons (MSN)',
        'MGE derived interneuron',
        'Midbrain derived inhibitory neurons',
        'Midbrain–hindbrain inhibitory neurons',
        'MSN-like neurons',
        'Other Inhibitory',
        'TFAP2B+ Inhibitory',
      ],
    },
    {
      group: 'Specialized neurotransmitter neurons',
      membersHaveClasses: true,
      members: [
        'Cholinergic',
        'Dopaminergic',
        'Monoaminergic',
        'Noradrenergic',
        'Orexinergic',
        'Serotonergic',
      ],
    },
  ],
};
