/**
 * @fileoverview Shows the staining pictures of one gene, with HPA's reading of each.
 * @module mcp-server/tools/definitions/get-images.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { baseEnrichment, baseTrailer, finishAnswer } from '@/mcp-server/shared/enrichment.js';
import {
  applyLimit,
  limitInput,
  nextOffset,
  noteOffsetPastEnd,
  offsetInput,
} from '@/mcp-server/shared/limits.js';
import {
  choice,
  geneIdentity,
  offByDefault,
  optionalChoice,
  optionalText,
  optionalTextList,
  textInput,
} from '@/mcp-server/shared/schemas.js';
import {
  describeDefaultAntibody,
  describeNoPictures,
  describeOneEach,
  describePage,
  describeScope,
  describeSelection,
  describeSize,
} from '@/mcp-server/tools/images/gaps.js';
import {
  countOtherKinds,
  describeMissing,
  describePicture,
  listAntibodies,
} from '@/mcp-server/tools/images/image-rows.js';
import { imagesOutput } from '@/mcp-server/tools/images/images-output.js';
import { formatImages } from '@/mcp-server/tools/images/images-text.js';
import { readPage } from '@/mcp-server/tools/images/read-page.js';
import { readGeneRecord } from '@/services/atlas/gene-record.js';
import { isLarge, selectPictures } from '@/services/atlas/picture-selection.js';
import { PICTURE_KINDS, PICTURE_SIZES, type PictureKind } from '@/services/atlas/types.js';
import { requireGene } from '@/services/vocabulary/one-gene.js';
import { resolvePictureNames } from '@/services/vocabulary/picture-names.js';
import { withRelease } from '@/services/vocabulary/release.js';
import { STAINING_LEVELS } from '@/services/vocabulary/sources.js';
import { given } from '@/utils/given.js';

const TOOL_NAME = 'hpa_get_images';

const DEFAULT_LIMIT = 4;
const MAX_PICTURES = 8;

export const getImagesTool = tool(TOOL_NAME, {
  title: 'Get images',
  description:
    "Show the Human Protein Atlas staining pictures for one human gene: antibody staining in normal tissue or tumors, immunofluorescence inside cells, multiplex staining that separates cell types, or western blots. Returns the pictures with their antibody and its reliability, and what HPA read from them: staining levels or overlaps with the donor's sex and age for tissue, tumors, and multiplex, places in the cell for cells, and lanes for blots. A reading covers every sample of a tissue or patient, not one picture.",
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    gene: textInput(
      'One gene: symbol, synonym, Ensembl gene ID, or UniProt accession. For a protein name from a paper, pass the symbol: CDH1 for E-cadherin.',
    ),
    kind: choice(
      PICTURE_KINDS,
      'tissue',
      'tissue is antibody staining in normal tissue, cancer the same in tumors, cell immunofluorescence in cell lines, multiplex staining that tells the cell types of a tissue apart, western_blot a test of each antibody. Default tissue.',
    ),
    names: optionalTextList(
      20,
      'Tissues, cancers, or cell lines. Without it: the pictures HPA chose as representative, or for cancer the first of each cancer. Not for western_blot.',
    ),
    antibody: optionalText(
      "Such as HPA076165. Default the antibody behind HPA's representative picture, or for a name it has no picture of, the next that has one; for western_blot, every antibody. For the tumors that hpa_get_cancer_evidence counted, pass its antibody_id.",
    ),
    level: optionalChoice(
      STAINING_LEVELS,
      'Keep only pictures HPA read at this staining level: a tumor by its patient, a tissue if any of its cell types has it. tissue and cancer only.',
    ),
    all_samples: offByDefault('Every patient or field instead of the first for each name.'),
    size: choice(
      PICTURE_SIZES,
      'medium',
      'Default medium. full is the largest copy HPA has, one picture per call whatever limit says; continue with next_offset.',
    ),
    channel: optionalText(
      'One color alone. cell: green (the target protein), blue (nucleus), red (usually microtubules), or yellow (usually the endoplasmic reticulum); default all together. multiplex: a cell type of the panel, or antibody, the default for whole samples.',
    ),
    limit: limitInput(
      DEFAULT_LIMIT,
      "Pictures per call. Default 4; a larger value returns at most 8 and says so. Always one per call with size full, for whole multiplex samples (with channel or all_samples), and for HPA's representative cell pictures.",
    ),
    offset: offsetInput(
      'Pictures to skip. Pass next_offset from the last response, with every other input unchanged.',
    ),
  }),
  output: imagesOutput,
  enrichment: baseEnrichment,
  enrichmentTrailer: baseTrailer,
  errors: [
    {
      reason: 'gene_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'HPA lists no protein-coding gene under this name.',
      recovery:
        'Pass the gene symbol if you know it, or find the gene with query in hpa_search_genes and pass its Ensembl ID. HPA holds protein-coding genes only.',
      thrownBy: 'service',
    },
    {
      reason: 'gene_ambiguous',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The name fits several genes, listed in data.matches.',
      recovery: 'Repeat the call with one of the Ensembl IDs listed in this error.',
      thrownBy: 'service',
    },
    {
      reason: 'antibody_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'The antibody has no pictures of this kind for the gene.',
      recovery: 'Repeat the call without antibody, or with one listed in this error.',
      thrownBy: 'service',
    },
    {
      reason: 'option_not_for_kind',
      code: JsonRpcErrorCode.ValidationError,
      when: 'level, channel, or names was given for a kind that has none.',
      recovery: 'Remove the option named in this error, or change kind, and repeat the call.',
    },
    {
      reason: 'channel_not_found',
      code: JsonRpcErrorCode.NotFound,
      when: 'No picture of this kind has the channel.',
      recovery: 'Repeat the call with a channel listed in this error, or without channel.',
      thrownBy: 'service',
    },
    {
      reason: 'unknown_name',
      code: JsonRpcErrorCode.ValidationError,
      when: "One of names is not in HPA's vocabulary for this kind.",
      recovery:
        'Call hpa_list_reference with the topic named in this error, pass one of its values, and repeat the call.',
      thrownBy: 'service',
    },
    {
      reason: 'limit_too_large',
      code: JsonRpcErrorCode.ValidationError,
      when: 'limit is over the cap and clamping is off.',
      recovery:
        'Repeat the call with limit at or below the cap named in this error, then continue with offset.',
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
        'Wait the seconds in retryAfter, then repeat this same call, with fewer pictures if it happens again.',
      thrownBy: 'service',
    },
    {
      reason: 'deadline_exceeded',
      code: JsonRpcErrorCode.Timeout,
      when: 'The call used its 50 seconds.',
      retryable: true,
      recovery:
        'Repeat this same call. Parts already read are kept, so it continues from there; ask for fewer pictures if it happens again.',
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
      const { kind, offset, size } = input;
      const misplaced = findMisplacedOption(input);
      if (misplaced) {
        throw ctx.fail('option_not_for_kind', misplaced.message, {
          option: misplaced.option,
          kind,
        });
      }
      const resolved = requireGene(snapshot, input.gene);
      const { gene } = resolved;
      const names =
        input.names && kind !== 'western_blot'
          ? resolvePictureNames(snapshot, kind, input.names)
          : undefined;

      const record = await readGeneRecord(scope, gene.ensemblId);
      const { pictures } = record;
      const selection = selectPictures(pictures, {
        kind,
        names,
        antibody: input.antibody,
        level: input.level,
        channel: input.channel,
        allSamples: input.all_samples,
      });
      const { antibodyId, chosen } = selection;
      const isOneEach = chosen.some((picture) => isLarge(picture, size));
      const limit = applyLimit(
        scope,
        TOOL_NAME,
        input.limit,
        DEFAULT_LIMIT,
        isOneEach ? 1 : MAX_PICTURES,
        isOneEach ? 'picture of this size' : 'pictures',
      );
      const page = chosen.slice(offset, offset + limit);
      const downloaded = await readPage(scope, page, size, offset);
      const { served, unavailable } = downloaded;
      const next = nextOffset(offset, page.length, chosen.length);

      if (antibodyId === undefined) {
        notices.push(describeNoPictures(gene, pictures, kind));
      } else if (
        input.antibody === undefined &&
        chosen.some(({ picture }) => picture.antibodyId === antibodyId)
      ) {
        notices.push(...describeDefaultAntibody(pictures, kind, antibodyId));
      }
      notices.push(
        ...describeSelection(selection, kind),
        ...describeSize(selection, size, kind),
        ...describePage(downloaded),
      );
      if (isOneEach) notices.push(...describeOneEach(selection, size, kind, next));
      noteOffsetPastEnd(scope, offset, chosen.length);

      const shown = served.map((picture) => describePicture(picture, record, gene, release));
      finishAnswer(scope, kind === 'cell' && served.length > 0 ? ['cell_pictures'] : []);
      return {
        ...geneIdentity(resolved),
        kind,
        size,
        pictures: shown,
        total: chosen.length,
        ...given({ next_offset: next }),
        unavailable: unavailable.map(describeMissing),
        available: listAntibodies(pictures, kind, antibodyId),
        other_kinds: countOtherKinds(pictures, kind),
        caveats: describeScope(kind, shown, input.all_samples),
      };
    }),

  format: formatImages,
});

/** An option that would select nothing, because no picture of the kind has what it is about. */
function findMisplacedOption({
  channel,
  kind,
  level,
  names,
}: {
  channel?: string | undefined;
  kind: PictureKind;
  level?: string | undefined;
  names?: readonly string[] | undefined;
}): { message: string; option: string } | undefined {
  if (level !== undefined && kind !== 'tissue' && kind !== 'cancer') {
    return {
      option: 'level',
      message: `level is for kind tissue and cancer: HPA gives ${kind} pictures no staining level.`,
    };
  }
  if (channel !== undefined && kind !== 'cell' && kind !== 'multiplex') {
    return {
      option: 'channel',
      message: `channel is for kind cell and multiplex: ${kind} pictures have no separate colors.`,
    };
  }
  if (names && kind === 'western_blot') {
    return {
      option: 'names',
      message:
        'names is for tissues, cancers, and cell lines, and a western blot shows several in its lanes. Choose a blot with antibody.',
    };
  }
  return;
}
