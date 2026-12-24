/**
 * @fileoverview The output of `hpa_get_cancer_evidence`.
 * @module mcp-server/tools/cancer/evidence-output
 */

import { z } from '@cyanheads/mcp-ts-core';
import { geneIdentityFields, pageUrlField, unresolvedFields } from '@/mcp-server/shared/schemas.js';
import { EVIDENCE } from '@/services/cancer/evidence-plan.js';

const evidenceField = z.enum(EVIDENCE).describe('Kind of evidence.');
const tcgaCancerField = z.string().describe('TCGA label of the cancer.');
const cohortField = z
  .enum(['tcga', 'validation'])
  .describe('tcga, or the independent validation cohort that 10 of the 21 cancers have.');

const survivalSchema = z
  .object({
    results: z
      .array(
        z
          .object({
            cancer: tcgaCancerField,
            cohort: cohortField,
            verdict: z
              .enum(['prognostic', 'unprognostic'])
              .describe('unprognostic is a result: tested, with p at 0.001 or above.'),
            direction: z
              .enum(['favorable', 'unfavorable'])
              .optional()
              .describe(
                'favorable: patients with high RNA lived longer. Absent when unprognostic.',
              ),
            strength: z
              .enum(['potential', 'validated'])
              .optional()
              .describe('validated: both cohorts agree. Absent when unprognostic.'),
            log_rank_p: z
              .number()
              .describe('Log-rank p-value, not adjusted for the choice of cutoff.'),
            log_rank_p_text: z.string().describe('The p-value as HPA wrote it.'),
          })
          .describe('One cohort of one cancer.'),
      )
      .describe('Cohorts with a result, in the order of the cancer list.'),
    not_tested: z
      .array(
        z
          .object({ cancer: tcgaCancerField, cohort: cohortField })
          .describe('One cohort of one cancer.'),
      )
      .describe('Cohorts HPA has no result for, which is not the same as unprognostic.'),
  })
  .describe('RNA level and patient survival. Absent when not read.');

const tumorVsNormalSchema = z
  .object({
    results: z
      .array(
        z
          .object({
            cancer: z.string().describe('CPTAC label of the cancer.'),
            log2_fold_change: z
              .number()
              .describe('Protein in tumor over normal tissue. Above 0 is more in tumor.'),
            adjusted_p: z.number().describe('Adjusted p-value.'),
            adjusted_p_text: z.string().describe('The adjusted p-value as HPA wrote it.'),
          })
          .describe('One cancer.'),
      )
      .describe('Cancers the protein was measured in, in the order of the cancer list.'),
    not_measured: z
      .array(z.string())
      .describe('Cancers without a value for this protein, which does not mean no change.'),
  })
  .describe('Protein in tumor against normal tissue. Absent when not read.');

const antibodyReliabilityField = z
  .string()
  .optional()
  .describe("HPA's verdict on the antibody in tissue staining, from enhanced to uncertain.");

const tumorCountsField = z.array(
  z
    .object({
      cancer: z.string().describe('Cancer.'),
      high: z.number().describe('Patients with high staining.'),
      medium: z.number().describe('Patients with medium staining.'),
      low: z.number().describe('Patients with low staining.'),
      not_detected: z.number().describe('Patients without staining.'),
      patients: z.number().describe('Patients in all.'),
    })
    .describe('One cancer.'),
);

const stainingSchema = z
  .object({
    assessed: z
      .boolean()
      .describe(
        'False when HPA has no staining of this gene in the cancers read, which is not a negative result.',
      ),
    antibody_id: z
      .string()
      .optional()
      .describe(
        'The antibody results are from. Pass it as antibody to hpa_get_images to see these tumors. Absent when it is not known.',
      ),
    reliability: antibodyReliabilityField,
    results: tumorCountsField.describe(
      'Patients at each level, by cancer: the counts HPA publishes for the gene, which are from one antibody.',
    ),
    other_antibodies: z
      .array(
        z
          .object({
            antibody_id: z.string().describe('HPA antibody ID.'),
            reliability: antibodyReliabilityField,
            results: tumorCountsField.describe('Patients at each level, by cancer.'),
          })
          .describe('One antibody.'),
      )
      .optional()
      .describe(
        "What the gene's other antibodies showed in the same cancers, which can be very different. Absent when they could not be read.",
      ),
  })
  .describe('Antibody staining of tumors. Absent when not read.');

const rnaSchema = z
  .object({
    class: z
      .string()
      .optional()
      .describe(
        'Specificity among the 21 cancers, such as Cancer enhanced. Absent when HPA has no tumor RNA for the gene.',
      ),
    distribution: z
      .string()
      .optional()
      .describe('How many of the cancers the gene is detected in, such as Detected in many.'),
    score: z
      .number()
      .optional()
      .describe(
        'Fold between the enriched cancer or group and the next. Enriched and group enriched only.',
      ),
    elevated: z
      .array(
        z
          .object({
            cancer: tcgaCancerField,
            value: z.number().optional().describe('RNA level.'),
            unit: z.string().describe('Unit of value.'),
          })
          .describe('One cancer.'),
      )
      .describe(
        'Every cancer the gene is elevated in, highest first, whichever cancer was asked for. The others have no published value.',
      ),
  })
  .describe('RNA among cancers. Absent when not read.');

const geneSchema = z
  .object({
    ...geneIdentityFields,
    page_url: pageUrlField.describe("The gene's cancer page in this HPA release, to cite."),
    survival: survivalSchema.optional(),
    tumor_vs_normal: tumorVsNormalSchema.optional(),
    staining: stainingSchema.optional(),
    rna: rnaSchema.optional(),
  })
  .describe('One gene.');

export const evidenceOutput = z.object({
  genes: z.array(geneSchema).describe('The genes that were read, in the order asked.'),
  methods: z
    .object({
      survival: z.string().optional().describe('How survival was tested.'),
      tumor_vs_normal: z.string().optional().describe('What the fold changes compare.'),
      staining: z.string().optional().describe('What the staining counts are.'),
      rna: z.string().optional().describe('What the RNA class compares.'),
    })
    .describe('How to read each kind of evidence in this answer.'),
  not_covered: z
    .array(
      z
        .object({
          cancer: z.string().describe('The cancer asked for.'),
          evidence: evidenceField,
        })
        .describe('One kind of evidence.'),
    )
    .describe('Evidence whose data covers other cancers and not the one asked for.'),
  evidence_unavailable: z
    .array(
      z
        .object({
          evidence: evidenceField,
          reason: z.string().describe('Such as upstream_unavailable or data_loading.'),
          retry_after: z.number().optional().describe('Seconds to wait before asking again.'),
        })
        .describe('One kind of evidence.'),
    )
    .describe('Evidence that could not be read this time. The rest is complete.'),
  ...unresolvedFields,
});

export type EvidenceOutput = z.output<typeof evidenceOutput>;
export type GeneEvidence = EvidenceOutput['genes'][number];
