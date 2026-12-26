/**
 * @fileoverview Reads the evidence on genes in cancer: survival, protein in tumor
 * against normal tissue, tumor staining, and RNA among cancers.
 * @module mcp-server/tools/definitions/get-cancer-evidence.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { type CreditKey, genePageUrl } from '@/mcp-server/shared/credits.js';
import { baseEnrichment, baseTrailer, finishAnswer } from '@/mcp-server/shared/enrichment.js';
import {
  applyGeneCap,
  applyLimit,
  describeGeneCapDeferred,
  MAX_GENE_INPUT,
  optionalLimitInput,
} from '@/mcp-server/shared/limits.js';
import {
  geneIdentity,
  geneListInput,
  optionalChoiceList,
  optionalText,
  unresolvedGenes,
} from '@/mcp-server/shared/schemas.js';
import { describeUnavailable } from '@/mcp-server/shared/settle-parts.js';
import { evidenceOutput } from '@/mcp-server/tools/cancer/evidence-output.js';
import {
  describeEvidence,
  describeMethods,
  describeWithoutAntibodies,
} from '@/mcp-server/tools/cancer/evidence-rows.js';
import { renderEvidence } from '@/mcp-server/tools/cancer/evidence-text.js';
import { readEvidence } from '@/mcp-server/tools/cancer/read-evidence.js';
import { EVIDENCE, type Evidence, planEvidence } from '@/services/cancer/evidence-plan.js';
import {
  describeUnresolved,
  dropGenes,
  resolveGenes,
} from '@/services/vocabulary/gene-resolver.js';
import { withRelease } from '@/services/vocabulary/release.js';
import { given } from '@/utils/given.js';

/** The staining is HPA's own. */
const CREDITS: Readonly<Partial<Record<Evidence, CreditKey>>> = {
  survival: 'survival',
  tumor_vs_normal: 'tumor_vs_normal',
  rna: 'cancer_rna',
};

const TOOL_NAME = 'hpa_get_cancer_evidence';
const DEFAULT_LIMIT_ALL_CANCERS = 5;
const MAX_GENES = 20;

export const getCancerEvidenceTool = tool(TOOL_NAME, {
  title: 'Get cancer evidence',
  description:
    'Read what the Human Protein Atlas holds on human genes in cancer (up to 20 per call; default 5 when cancer is omitted): association with patient survival, protein change between tumor and normal tissue, antibody staining across tumor patients, and RNA specificity among cancers. Name one cancer or read all of them; remaining genes are returned in deferred. To find genes by survival or tumor protein change, use hpa_search_genes.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    genes: geneListInput(
      MAX_GENE_INPUT,
      'Symbol, synonym, Ensembl gene ID, or UniProt accession. Up to 20 resolved genes are read per call; any beyond limit or 20 are listed in deferred. For a protein name from a paper, pass the symbol: CDH1 for E-cadherin.',
    ),
    cancer: optionalText(
      "Plain name such as pancreatic cancer, or a dataset's own label such as Lung Adenocarcinoma. Leave out for every cancer.",
    ),
    evidence: optionalChoiceList(
      EVIDENCE,
      'Default all four. survival relates RNA level in the tumor to patient survival, tumor_vs_normal is protein by mass spectrometry, staining is antibody staining of tumors, rna is the class among cancers.',
    ),
    limit: optionalLimitInput(
      'Genes to read in one call. Default 5 when cancer is omitted, 20 when cancer is set; a larger value returns at most 20 and says so. Remaining resolved genes are returned in deferred.',
    ),
  }),
  output: evidenceOutput,
  enrichment: baseEnrichment,
  enrichmentTrailer: baseTrailer,
  errors: [
    {
      reason: 'unknown_name',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The cancer is in none of the datasets.',
      recovery:
        'Call hpa_list_reference with the topic named in this error, pass one of its values, and repeat the call.',
      thrownBy: 'service',
    },
    {
      reason: 'too_many_genes',
      code: JsonRpcErrorCode.ValidationError,
      when: 'More than 20 resolved genes were given and clamping is off.',
      recovery: 'Split genes into batches of at most 20 per call and repeat.',
      thrownBy: 'service',
    },
    {
      reason: 'limit_too_large',
      code: JsonRpcErrorCode.ValidationError,
      when: 'limit is over 20 and clamping is off.',
      recovery:
        'Repeat the call with limit at or below 20, then pass deferred in genes for the remaining genes.',
      thrownBy: 'service',
    },
    {
      reason: 'upstream_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'HPA failed, dropped the connection, or sent a page or a cut-off body instead of data, three times.',
      retryable: true,
      recovery:
        'Wait a minute and repeat this same call. If it fails again, tell the user that the Human Protein Atlas is not answering.',
      thrownBy: 'service',
    },
    {
      reason: 'upstream_busy',
      code: JsonRpcErrorCode.RateLimited,
      when: 'HPA answered 429, or the wait for a request slot exceeds the time left.',
      retryable: true,
      recovery:
        'Wait the seconds in retryAfter, then repeat this same call, with fewer genes if it happens again.',
      thrownBy: 'service',
    },
    {
      reason: 'deadline_exceeded',
      code: JsonRpcErrorCode.Timeout,
      when: 'The call used its 50 seconds.',
      retryable: true,
      recovery:
        'Repeat this same call. Parts already read are kept, so it continues from there; ask for fewer genes if it happens again.',
      thrownBy: 'service',
    },
    {
      reason: 'data_loading',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'A data file the call needs is still downloading.',
      retryable: true,
      recovery:
        'Wait the seconds in retryAfter, then repeat this same call. hpa_list_reference with topic data_status shows progress.',
      thrownBy: 'service',
    },
    {
      reason: 'data_load_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The last download or load of a needed file failed.',
      retryable: true,
      recovery:
        'Repeat the call after the seconds in retryAfter. hpa_list_reference with topic data_status names the file and the cause.',
      thrownBy: 'service',
    },
    {
      reason: 'upstream_changed',
      code: JsonRpcErrorCode.SerializationError,
      when: 'HPA no longer returns this data in the expected form.',
      recovery:
        'Tell the user to check for a newer version of this server. hpa_list_reference with topic data_status shows the release in use.',
      thrownBy: 'service',
    },
  ],

  handler: (input, ctx) =>
    withRelease(ctx, async (scope) => {
      const { notices, release, snapshot } = scope;
      const plan = planEvidence(input.evidence, input.cancer);
      const asked = resolveGenes(snapshot, input.genes, { max: MAX_GENE_INPUT });
      const { read: capped, deferred: capDeferred } = applyGeneCap(
        scope,
        TOOL_NAME,
        asked.genes,
        MAX_GENES,
      );
      const fallback = input.cancer === undefined ? DEFAULT_LIMIT_ALL_CANCERS : MAX_GENES;
      const limit = applyLimit(
        scope,
        TOOL_NAME,
        input.limit ?? fallback,
        fallback,
        MAX_GENES,
        'genes',
        false,
      );
      const readSlice = capped.slice(0, limit);
      const limitDeferred = capped.slice(limit).map(({ gene }) => gene.ensemblId);
      const deferred = [...limitDeferred, ...capDeferred];
      const reading = await readEvidence(
        scope,
        readSlice.map(({ gene }) => gene.ensemblId),
        plan,
      );
      const resolution = dropGenes({ ...asked, genes: readSlice }, reading.dropped);
      const read = EVIDENCE.filter(
        (evidence) => reading.evidence[evidence] && resolution.genes.length > 0,
      );

      notices.push(
        ...describeUnresolved(resolution),
        ...describeDeferred(
          asked.genes.length,
          readSlice.length,
          limit,
          limitDeferred.length,
          capDeferred.length,
        ),
        ...plan.notices,
        ...describeUnavailable(reading.failed, 'evidence'),
        ...describeWithoutAntibodies(
          reading.withoutAntibodies,
          resolution.genes.map(({ gene }) => gene),
        ),
      );
      finishAnswer(
        scope,
        read.flatMap((evidence) => CREDITS[evidence] ?? []),
      );
      return {
        genes: resolution.genes.map((resolved) => ({
          ...geneIdentity(resolved),
          page_url: genePageUrl(release, resolved.gene, 'cancer'),
          ...describeEvidence(reading.evidence, resolved.gene.ensemblId),
        })),
        deferred,
        methods: describeMethods(read),
        not_covered: plan.notCovered.map(({ cancer, evidence }) => ({ cancer, evidence })),
        evidence_unavailable: reading.failed.map(({ part, reason, retryAfter }) => ({
          evidence: part,
          reason,
          ...given({ retry_after: retryAfter }),
        })),
        ...unresolvedGenes(resolution),
      };
    }),

  format: (result) => [{ type: 'text', text: renderEvidence(result) }],
});

function describeDeferred(
  totalResolved: number,
  readCount: number,
  limit: number,
  limitDeferredCount: number,
  capDeferredCount: number,
): string[] {
  if (limitDeferredCount === 0 && capDeferredCount === 0) return [];
  if (capDeferredCount > 0 && limitDeferredCount > 0) {
    return [
      `Read ${readCount} of ${totalResolved} resolved genes (limit ${limit}; at most ${MAX_GENES} per call). Repeat the call with the Ensembl IDs in deferred for the rest.`,
    ];
  }
  if (capDeferredCount > 0) return [describeGeneCapDeferred(MAX_GENES)];
  return [
    `Read ${readCount} of ${totalResolved} resolved genes (limit ${limit}). Repeat the call with the Ensembl IDs in deferred for the rest.`,
  ];
}
