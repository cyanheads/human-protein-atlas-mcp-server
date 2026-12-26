/**
 * @fileoverview Gene profiles as Markdown: single values as pairs, lists of rows as
 * tables, one heading for each gene.
 * @module mcp-server/tools/gene/gene-text
 */

import { geneLabels, unresolvedTables } from '@/mcp-server/shared/gene-tables.js';
import { facts, heading, link, sections, table, titled } from '@/mcp-server/shared/render.js';
import type { GeneOutput, GeneProfile } from './gene-output.js';

const NONE = 'none';

/** An empty list that says something: a blank cell reads as not known. */
const orNone = (names: readonly string[]) => (names.length > 0 ? names : NONE);

export function renderGenes(result: GeneOutput): string {
  const label = geneLabels(result.genes);
  return sections(
    ...result.genes.map((gene) => renderGene(gene, label(gene))),
    titled(
      2,
      'Sections that could not be read',
      table(
        ['Ensembl ID', 'Section', 'Reason', 'Retry after, seconds'],
        result.sections_unavailable.map(({ ensembl_id, reason, retry_after, section }) => [
          ensembl_id,
          section,
          reason,
          retry_after,
        ]),
      ),
    ),
    facts(['Deferred', result.deferred]),
    unresolvedTables(result),
  );
}

const renderGene = (gene: GeneProfile, label: string): string =>
  sections(
    heading(2, label),
    facts(
      ['Symbol', gene.symbol],
      ['Ensembl ID', gene.ensembl_id],
      ['UniProt', gene.uniprot],
      ['Asked as', gene.inputs],
      ['Also a synonym of', gene.also_synonym_of],
    ),
    facts(
      ['Description', gene.description],
      ['Synonyms', gene.synonyms],
      ['Chromosome', gene.chromosome],
      ['Protein evidence', gene.protein_evidence],
    ),
    facts(['Protein classes', gene.protein_classes]),
    facts(
      ['Biological processes', gene.biological_processes],
      ['Molecular functions', gene.molecular_functions],
      ['Disease involvement', gene.disease_involvement],
    ),
    facts(
      ['Secretome location', gene.secretome_location],
      ['Secretome function', gene.secretome_function],
    ),
    facts(
      ['Blood, immunoassay', gene.blood_concentration?.immunoassay_amount],
      ['In pg/L', gene.blood_concentration?.immunoassay_pg_per_l],
      ['Blood, mass spectrometry', gene.blood_concentration?.mass_spec_amount],
      ['In pg/L', gene.blood_concentration?.mass_spec_pg_per_l],
    ),
    facts(
      ['Main locations', gene.main_locations],
      ['Additional locations', gene.additional_locations],
      ['Location reliability', gene.location_reliability],
      ['Staining reliability', gene.staining_reliability],
    ),
    facts(
      ['Antibodies', orNone(gene.antibody_ids)],
      ["Partners in HPA's wider set", gene.partner_count],
    ),
    facts(['Page', link(gene.page_url, gene.page_url)]),
    titled(3, 'Specificity classes', classTable(gene)),
    titled(
      3,
      'Expression clusters',
      table(
        ['Resource', 'Cluster', 'Search'],
        gene.clusters.map(({ cluster, resource, search }) => [resource, cluster, search]),
      ),
    ),
    renderStaining(gene.staining),
    renderSubcellular(gene.subcellular),
    renderAntibodies(gene.antibodies),
    renderIsoforms(gene.isoforms),
    renderOrthologs(gene.orthologs),
    renderInteractions(gene.interactions),
  );

const classTable = ({ classes }: GeneProfile) =>
  table(
    ['Source', 'Among neurons', 'Class', 'Distribution', 'Specificity score', 'Tau', 'Elevated in'],
    classes.map((entry) => [
      entry.source,
      entry.among_neurons,
      entry.class,
      entry.distribution,
      entry.score,
      entry.tau,
      entry.elevated?.map(({ name, unit, value }) =>
        value === undefined ? name : `${name}: ${value} ${unit}`,
      ),
    ]),
  );

// ── Sections ────────────────────────────────────────────────────────────

/** Says so where a section was read and holds nothing. */
const section = (title: string, ...body: readonly (string | undefined)[]): string =>
  sections(heading(3, title), sections(...body) || 'HPA reports none for this gene.');

const renderStaining = (staining: GeneProfile['staining']) =>
  staining &&
  section(
    'Staining',
    facts(['Summary', staining.summary]),
    facts(['Reliability', staining.reliability], ['Basis', staining.reliability_basis]),
    facts(
      ['In tumors', staining.cancer_summary],
      ['Antibody', staining.cancer_summary_antibody_id],
    ),
  );

const renderSubcellular = (subcellular: GeneProfile['subcellular']) =>
  subcellular &&
  section(
    'Place in the cell',
    facts(['Summary', subcellular.summary]),
    table(
      ['Location', 'Role', 'GO ID'],
      subcellular.locations.map(({ go_id, name, role }) => [name, role, go_id]),
    ),
  );

const renderAntibodies = (antibodies: GeneProfile['antibodies']) =>
  antibodies &&
  section(
    'Antibody evidence',
    table(
      ['Antibody', 'RRID', 'Clonality', 'First release', 'Also detects'],
      antibodies.map((antibody) => [
        antibody.antibody_id,
        antibody.rrid,
        antibody.clonality,
        antibody.first_release,
        orNone(antibody.also_targets),
      ]),
    ),
    table(
      ['Antibody', 'Assay', 'Verdict', 'Basis'],
      antibodies.flatMap(({ antibody_id, validation }) =>
        validation.map(({ assay, basis, verdict }) => [antibody_id, assay, verdict, basis]),
      ),
    ),
    table(
      ['Antibody', 'Cell line', 'Seen in'],
      antibodies.flatMap(({ antibody_id, cell_lines }) =>
        cell_lines.map(({ locations, name }) => [antibody_id, name, orNone(locations)]),
      ),
    ),
  );

const renderIsoforms = (isoforms: GeneProfile['isoforms']) =>
  isoforms &&
  section(
    'Isoforms',
    table(
      ['Transcript', 'Name', 'Dataset', 'Class'],
      isoforms.transcripts.map((transcript) => [
        transcript.id,
        transcript.name,
        transcript.dataset,
        transcript.class,
      ]),
    ),
  );

const renderOrthologs = (orthologs: GeneProfile['orthologs']) =>
  orthologs &&
  section(
    'Orthologs',
    table(
      ['Species', 'Ensembl ID', 'Identity, %', 'Rank'],
      orthologs.map(({ ensembl_id, identity_percent, rank, species }) => [
        species,
        ensembl_id,
        identity_percent,
        rank,
      ]),
    ),
  );

const renderInteractions = (interactions: GeneProfile['interactions']) =>
  interactions &&
  section(
    'Consensus partners',
    facts(
      ['Partners in the consensus set', interactions.total],
      ['Next offset', interactions.next_offset],
    ),
    table(
      ['Symbol', 'Ensembl ID', 'Datasets'],
      interactions.partners.map(({ datasets, ensembl_id, symbol }) => [
        symbol,
        ensembl_id,
        datasets,
      ]),
    ),
  );
