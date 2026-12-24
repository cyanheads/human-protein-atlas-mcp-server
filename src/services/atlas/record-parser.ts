/**
 * @fileoverview Turns a gene's XML into the `GeneRecord` the tools use.
 * @module services/atlas/record-parser
 */

import { given } from '@/utils/given.js';
import { humanCellAssays, readCellLines } from './cell-pictures.js';
import { readPictures } from './record-pictures.js';
import { plainTissueName, type SpellCellType, verdictOf } from './record-readings.js';
import { openRecord, type RecordElement, readNumber, unknownRecordForm } from './record-xml.js';
import type {
  AntibodyRecord,
  CancerStaining,
  GeneRecord,
  OrthologRecord,
  TranscriptRecord,
  ValidationAssay,
} from './types.js';

/**
 * Reads one gene. Nothing in the result refers to the document.
 *
 * @throws {McpError} `upstream_changed` when the record lacks what identifies the gene.
 */
export function parseGeneRecord(xml: string, spell: SpellCellType): GeneRecord {
  const entry = openRecord(xml);
  const symbol = entry.textOf('name');
  const ensemblId = entry
    .all('identifier')
    .find((identifier) => identifier.attribute('db') === 'Ensembl')
    ?.attribute('id');
  const version = entry.attribute('version');
  if (!(symbol && ensemblId && version)) throw unknownRecordForm();

  const pictures = readPictures(entry, spell);
  const stainingAntibody = pictures.find(({ kind }) => kind === 'tissue')?.antibodyId;
  return {
    symbol,
    ensemblId,
    majorVersion: version,
    antibodies: entry.all('antibody').flatMap(readAntibody),
    transcripts: entry.all('isoformExpression').flatMap(readTranscripts),
    orthologs: readOrthologs(entry),
    pictures,
    ...given({
      staining: readStainingSummary(entry, stainingAntibody),
      subcellular: readSubcellular(entry),
    }),
  };
}

function readStainingSummary(
  entry: RecordElement,
  antibodyId: string | undefined,
): GeneRecord['staining'] {
  const expression = entry.first('tissueExpression');
  if (!expression) return;
  // HPA sums up tumors per antibody, never for the gene.
  const tumors = entry
    .all('antibody')
    .find((antibody) => antibody.attribute('id') === antibodyId)
    ?.all('tissueExpression')
    .find((assay) => assay.attribute('assayType') === 'cancer')
    ?.textOf('summary');
  return given({
    summary: expression.textOf('summary'),
    reliability: verdictOf(expression),
    reliabilityBasis: expression.first('verification')?.attribute('description'),
    cancerSummary: antibodyId && tumors ? { antibodyId, text: tumors } : undefined,
  });
}

function readSubcellular(entry: RecordElement): GeneRecord['subcellular'] {
  const expression = entry.first('cellExpression');
  if (!expression) return;
  const locations = expression
    .all('data')
    .flatMap((data) => data.all('location'))
    .flatMap((location) => {
      const name = location.text;
      const role = location.attribute('status');
      return name && role ? [{ name, role, ...given({ goId: location.attribute('GOId') }) }] : [];
    });
  return { locations, ...given({ summary: expression.textOf('summary') }) };
}

// ── Antibodies ──────────────────────────────────────────────────────────

function readAntibody(antibody: RecordElement): AntibodyRecord[] {
  const id = antibody.attribute('id');
  if (!id) return [];
  return [
    {
      id,
      cellLines: humanCellAssays(antibody).flatMap(readCellLines),
      tumorStaining: readTumorStaining(antibody),
      validation: readValidation(antibody),
      ...given({
        clonality: antibody.attribute('clonality'),
        firstRelease: antibody.attribute('releaseVersion'),
        rrid: antibody.attribute('RRID'),
      }),
    },
  ];
}

const TUMOR_LEVELS: ReadonlyMap<
  string | undefined,
  Exclude<keyof CancerStaining, 'cancer'>
> = new Map([
  ['high', 'high'],
  ['medium', 'medium'],
  ['low', 'low'],
  ['not detected', 'notDetected'],
]);

/** Patients at each level, by cancer. A cancer whose levels aren't all known is left out. */
const readTumorStaining = (antibody: RecordElement): CancerStaining[] =>
  antibody
    .all('tissueExpression')
    .filter((assay) => assay.attribute('assayType') === 'cancer')
    .flatMap((assay) => assay.all('data'))
    .flatMap((data) => {
      const name = data.textOf('tissue');
      const levels = data
        .all('tissueCell')
        .flatMap((cell) => cell.all('level'))
        .map((level) => ({
          level: TUMOR_LEVELS.get(level.text?.toLowerCase()),
          patients: readNumber(level.attribute('count')),
        }));
      // HPA leaves out a level that no patient had.
      const counts = { high: 0, medium: 0, low: 0, notDetected: 0 };
      for (const { level, patients } of levels) {
        if (level === undefined || patients === undefined) return [];
        counts[level] = patients;
      }
      return name && levels.length > 0 ? [{ cancer: plainTissueName(name), ...counts }] : [];
    });

/** HPA's verdict on the antibody in each assay it was tested in. */
function readValidation(antibody: RecordElement): AntibodyRecord['validation'] {
  const checks = [
    ...antibody.all('tissueExpression').flatMap((assay) => check('staining', assay)),
    // Its parts are cell lines, cilia, sperm, and a knockdown, each with a verdict that often repeats.
    ...antibody
      .all('cellExpression')
      .flatMap((expression) => expression.all('subAssay'))
      .flatMap((assay) => check('immunofluorescence', assay)),
    ...antibody.all('westernBlot').flatMap((assay) => check('western_blot', assay)),
    ...antibody.all('proteinArray').flatMap((assay) => check('protein_array', assay)),
  ];
  return [...new Map(checks.map((entry) => [JSON.stringify(entry), entry])).values()];
}

function check(assay: ValidationAssay, element: RecordElement): AntibodyRecord['validation'] {
  const verdict = verdictOf(element);
  if (!verdict) return [];
  // Staining gives its reasons one by one, the other assays in one sentence.
  const reasons = element.all('validation').flatMap(({ text }) => (text ? [`${text}.`] : []));
  const basis =
    element.first('verification')?.attribute('description') ??
    (reasons.length > 0 ? reasons.join(' ') : undefined);
  return [{ assay, verdict, ...given({ basis }) }];
}

// ── Transcripts and orthologs ───────────────────────────────────────────

const TRANSCRIPT_DATASETS: ReadonlyMap<string | undefined, TranscriptRecord['dataset']> = new Map([
  ['hpaTissue', 'hpa'],
  ['gtexTissue', 'gtex'],
]);

function readTranscripts(expression: RecordElement): TranscriptRecord[] {
  const dataset = TRANSCRIPT_DATASETS.get(expression.attribute('assayType'));
  if (!dataset) return [];
  return expression.all('transcript').flatMap((transcript) => {
    const id = transcript.attribute('id');
    const name = transcript.attribute('name');
    return id && name
      ? [{ id, name, dataset, ...given({ class: transcript.attribute('specificity') }) }]
      : [];
  });
}

const readOrthologs = (entry: RecordElement): OrthologRecord[] =>
  entry
    .all('evolution')
    .flatMap((evolution) => evolution.all('orthogroup'))
    .flatMap((group) => group.all('ortholog'))
    .flatMap((ortholog) => {
      const species = ortholog.attribute('species');
      const ensemblId = ortholog.attribute('ensemblId');
      if (!(species && ensemblId)) return [];
      return [
        {
          species,
          ensemblId,
          ...given({
            identityPercent: readNumber(ortholog.attribute('identity')),
            rank: readNumber(ortholog.attribute('rank')),
          }),
        },
      ];
    });
