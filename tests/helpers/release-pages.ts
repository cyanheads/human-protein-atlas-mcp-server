/**
 * @fileoverview The three downloads a release snapshot is built from, written the way
 * the atlas writes them, from a snapshot's own fields, columns, and genes. A release
 * that differs in a few names is made by changing those first.
 * @module tests/helpers/release-pages
 */

import type { GeneEntry, ReleaseId, SearchField, Snapshot } from '@/services/vocabulary/types.js';
import { TEST_SNAPSHOT } from './request-scope.js';
import { zipAll } from './zip.js';

export const HOME_URL = 'https://www.proteinatlas.org/';
export const DATA_ACCESS_URL = 'https://www.proteinatlas.org/about/help/dataaccess';
export const GENE_TABLE_URL = 'https://www.proteinatlas.org/download/proteinatlas.tsv.zip';

const escapeText = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** The home page: the release in its linked data, then the search form. */
export const homePage = (
  { version, date }: ReleaseId,
  fields: Iterable<SearchField> = TEST_SNAPSHOT.fields.values(),
): string => `<!DOCTYPE html>
<html lang="en"><body>
\t\t<script type="application/ld+json">
\t\t{"@context":"http:\\/\\/schema.org","@type":"DataCatalog","name":"Human Protein Atlas","version":"${version}","dateModified":"${date}"}
\t\t</script>
${Array.from(fields, renderField).join('')}\t\t\t\t<div class="fieldButtons inline">
\t\t\t\t</div>
</body></html>`;

const renderField = ({ name, slots }: SearchField): string =>
  `<div data-id="${name}" class="field_${name} subSearchField hidden">${slots
    .map(
      ({ label, multiple, values }) => `\t\t\t\t<div class="part inline ">
\t\t\t\t\t${escapeText(label)}<br>
\t\t\t\t\t${
        values
          ? `<select tabindex="1" data-id="part" class="search_part"${multiple ? ' multiple' : ' '} ><option></option>${values.map((value) => `<option>${escapeText(value)}</option>`).join('')}</select>`
          : `<input type="text" tabindex="1" data-id="part" class="search_part"${multiple ? ' multiple' : ''}>`
      }\t\t\t\t</div>\n`,
    )
    .join('')}\t\t\t\t</div>\n`;

/** The page that lists the columns. Its first table is of something else. */
export const dataAccessPage = (
  columns: Snapshot['columns'] = TEST_SNAPSHOT.columns,
): string => `<!DOCTYPE html>
<html lang="en"><body>
<table>
<tr>
<td>compress</td>
<td>yes,no</td>
</tr>
</table>
<table>
\t<thead>
\t<tr>
\t\t<th>Column name</th>
\t\t<th>Columns parameter value</th>
\t</tr>
\t</thead>
\t<tbody>
${Array.from(columns, ([id, headers]) =>
  headers
    .map(
      (header) =>
        `\t\t\t<tr>\n\t\t\t<td>${escapeText(header)}</td>\n\t\t\t<td>${escapeText(id)}</td>\n\t\t</tr>\n`,
    )
    .join(''),
).join('')}\t</tbody>
</table>
</body></html>`;

const TABLE_HEADER = [
  'Gene',
  '"Gene synonym"',
  'Ensembl',
  '"Gene description"',
  'Uniprot',
  'Chromosome',
  '"Protein class"',
  '"Biological process"',
  '"Molecular function"',
  '"Disease involvement"',
  'Antibody',
  '"Reliability (IH)"',
];

const quoted = (values: readonly string[]): string =>
  values.length === 0 ? '' : `"${values.join(', ').replaceAll('"', '""')}"`;

/** The table of all genes. The first one has every keyword. */
export const geneTable = (
  genes: Iterable<GeneEntry> = TEST_SNAPSHOT.genes.values(),
  { biological_process, disease, molecular_function } = TEST_SNAPSHOT.names.keywords,
): string => {
  const valuesOf = (names: typeof disease) => quoted(names.entries.map(({ value }) => value));
  const rows = Array.from(genes, (gene, index) =>
    [
      gene.symbol,
      quoted(gene.synonyms),
      gene.ensemblId,
      `"${gene.description}"`,
      quoted(gene.uniprot),
      '1',
      '"Enzymes, Transporters"',
      index === 0 ? valuesOf(biological_process) : '',
      index === 0 ? valuesOf(molecular_function) : '',
      index === 0 ? valuesOf(disease) : '',
      quoted(gene.antibodies),
      'Approved',
    ].join('\t'),
  );
  return `${[TABLE_HEADER.join('\t'), ...rows].join('\n')}\n`;
};

/** The table as the atlas offers it for download. */
export const geneTableArchive = (table: string = geneTable()): Uint8Array<ArrayBuffer> =>
  zipAll({ 'proteinatlas.tsv': table });
