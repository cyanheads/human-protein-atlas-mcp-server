/**
 * @fileoverview The output of `hpa_get_images`.
 * @module mcp-server/tools/images/images-output
 */

import { z } from '@cyanheads/mcp-ts-core';
import {
  geneIdentityFields,
  nextOffsetField,
  patientCountFields,
} from '@/mcp-server/shared/schemas.js';
import { PICTURE_KINDS, PICTURE_SIZES } from '@/services/atlas/types.js';

const kindField = z.enum(PICTURE_KINDS);

const readingFields = {
  level: z
    .string()
    .optional()
    .describe(
      'Staining level: not_detected, low, medium, high. For a gradient, the direction staining rises in.',
    ),
  intensity: z.string().optional().describe('Such as strong or weak.'),
  quantity: z.string().optional().describe('Share of cells stained, such as >75%.'),
  location: z.string().optional().describe('Where in the cell, such as cytoplasmic/membranous.'),
};

const cellTypeSchema = z
  .object({
    cell_type: z
      .string()
      .describe('Cell type in the tissue, with its structure where HPA has one.'),
    ...readingFields,
    overlap: z
      .string()
      .optional()
      .describe("Multiplex only: how much the protein's staining overlaps this cell type."),
  })
  .describe('One cell type.');

const patientSchema = z
  .object({
    sex: z.string().optional().describe('As HPA publishes it.'),
    age: z.string().optional().describe('In years.'),
    patient_id: z
      .string()
      .optional()
      .describe('Number HPA publishes. The same number is the same donor, in any picture.'),
    ...readingFields,
    tissue_notes: z
      .array(z.string())
      .optional()
      .describe('Diagnosis and site of the sample, such as Duct carcinoma.'),
    pictures_read: z
      .number()
      .optional()
      .describe(
        'Tumors only: pictures of this tumor that the one reading covers. Over 1, a single picture can look weaker or stronger than its level.',
      ),
  })
  .describe("The donor, and for a tumor HPA's one reading of it.");

const channelSchema = z
  .object({
    color: z.string().describe('Color in the picture.'),
    marks: z.string().describe('What has this color.'),
  })
  .describe('One color.');

const pictureSchema = z
  .object({
    name: z.string().describe('Tissue, cancer, or cell line. For a western blot, the antibody.'),
    sample: z
      .number()
      .optional()
      .describe('1 or 2 where HPA read two samples of the tissue. They are separate readings.'),
    panel: z
      .string()
      .optional()
      .describe('Multiplex only: the set of cell types stained together.'),
    view: z
      .enum(['whole', 'crop'])
      .describe('A crop is a detail HPA chose to represent the gene or the antibody.'),
    antibody_id: z.string().describe('HPA antibody ID.'),
    reliability: z
      .string()
      .optional()
      .describe("HPA's verdict on the antibody in this assay, from enhanced to uncertain."),
    cell_types: z
      .array(cellTypeSchema)
      .optional()
      .describe(
        "HPA's reading of the whole tissue with this antibody, over all its samples. It is not a reading of this picture alone.",
      ),
    patient: patientSchema.optional(),
    patients_by_level: z
      .object(patientCountFields)
      .optional()
      .describe(
        'Tumors only: every patient of this cancer that HPA read with this antibody, by level. The picture is of one of them, so judge the cancer by these counts and not by the one shown. A few patients have a reading and no picture.',
      ),
    locations: z
      .array(z.string())
      .optional()
      .describe(
        'Cell pictures: places the protein was seen in this cell line. Empty when HPA saw it in none.',
      ),
    channels: z.array(channelSchema).optional().describe('What each color in the picture marks.'),
    scale_um_per_px: z
      .number()
      .optional()
      .describe(
        'Micrometers per pixel, for a full copy of a cell picture. HPA publishes none for a medium copy or a crop.',
      ),
    z_index: z
      .number()
      .optional()
      .describe('Cilia and sperm: the focal plane shown, the one HPA selected.'),
    z_planes: z.number().optional().describe('Cilia and sperm: focal planes in the stack.'),
    lanes: z.array(z.string()).optional().describe('Western blot: lanes from left to right.'),
    caption: z.string().optional().describe("HPA's sentence about the picture or the blot."),
    mime_type: z.string().describe('image/jpeg or image/png.'),
    bytes: z.number().describe('Size of the picture before base64.'),
    data: z.string().describe('The picture in base64. Also sent as an image, in the same order.'),
    image_url: z.string().describe('Address of this copy.'),
    page_url: z.string().describe('HPA page that shows the picture, to cite.'),
  })
  .describe('One picture.');

const unavailableSchema = z
  .object({
    name: z.string().describe('Tissue, cancer, or cell line. For a western blot, the antibody.'),
    image_url: z.string().describe('Address that gave no picture.'),
    reason: z
      .string()
      .describe(
        'Such as missing, no_medium_copy, not_an_image, other_host (not requested), or upstream_unavailable.',
      ),
    retry_with: z
      .object({
        size: z.enum(PICTURE_SIZES).optional().describe('Pass this size.'),
        offset: z.number().describe('Pass this offset.'),
        limit: z.number().optional().describe('Pass this limit.'),
      })
      .optional()
      .describe('Inputs to change to ask for it again. Absent when HPA has no such file.'),
  })
  .describe('One picture that could not be shown.');

export const imagesOutput = z.object({
  ...geneIdentityFields,
  kind: kindField.describe('Kind of picture.'),
  size: z
    .enum(PICTURE_SIZES)
    .describe('Size asked for. Crops, blots, and multiplex pictures have one size only.'),
  pictures: z
    .array(pictureSchema)
    .describe("One page, in HPA's order: by antibody, tissue or cancer, patient, and sample."),
  total: z.number().describe('Pictures that match, over all pages.'),
  next_offset: nextOffsetField,
  unavailable: z.array(unavailableSchema).describe('Pictures of this page that are not shown.'),
  available: z
    .array(
      z
        .object({
          kind: kindField.describe('Kind asked for.'),
          antibody_id: z.string().describe('Pass this in antibody.'),
          pictures: z.number().describe('Whole pictures from this antibody, crops not counted.'),
          names: z
            .array(z.string())
            .optional()
            .describe('What it was used on. Listed for the antibody this answer used.'),
        })
        .describe('One antibody.'),
    )
    .describe('What HPA has of this kind for the gene, by antibody.'),
  other_kinds: z
    .array(
      z
        .object({
          kind: kindField.describe('Pass this in kind.'),
          pictures: z.number().describe('Whole pictures from all antibodies, crops not counted.'),
        })
        .describe('One kind.'),
    )
    .describe('Other kinds HPA has for the gene.'),
  caveats: z.array(z.string()).describe('What to keep in mind when reading this answer.'),
});

export type ImagesOutput = z.output<typeof imagesOutput>;
export type PictureRow = ImagesOutput['pictures'][number];
