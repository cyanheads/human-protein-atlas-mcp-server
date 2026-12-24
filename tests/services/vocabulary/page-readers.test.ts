/**
 * @fileoverview Tests for reading HPA's pages and its table of genes. The excerpts are
 * from release 26.0, shortened between their parts.
 *
 * Human Protein Atlas (v26.proteinatlas.org), CC BY 4.0.
 *
 * @module tests/services/vocabulary/page-readers.test
 */

import { describe, expect, it } from 'vitest';
import { readGeneTable } from '@/services/vocabulary/gene-table.js';
import { readColumnList, readOptions, readSearchForm } from '@/services/vocabulary/page-readers.js';
import {
  byNewest,
  parseReleaseKey,
  readRelease,
  releaseKey,
  sameRelease,
} from '@/services/vocabulary/release-id.js';
import { readTissueLevels, readValueColumns } from '@/services/vocabulary/value-columns.js';
import { BUNDLED_SNAPSHOT } from '../../helpers/bundled-snapshot.js';

const FORM = `
<div data-id="gene_name" class="field_gene_name subSearchField hidden">										<div class="gene inline ">
											Gene name<br>
											<input type="text" tabindex="7" data-id="gene" class="search_gene autocomplete">										</div>
										</div>
				<div data-id="uniprot_keyword" class="field_uniprot_keyword subSearchField hidden">										<div class="kw_cat inline ">
											Category<br>
											<select tabindex="10" data-id="kw_cat" class="search_kw_cat dropselect"  subselect="keyword"><option></option><option>Biological process</option><option>Molecular function</option><option>Disease</option></select>										</div>
																				<div class="keyword inline hidden">
											Keyword<br>
											<select tabindex="11" data-id="keyword" class="search_keyword dropfilter" multiple ></select>										</div>
										</div>
				<div data-id="subcell_location" class="field_subcell_location subSearchField hidden">										<div class="location inline ">
											Location<br>
											<select tabindex="88" data-id="location" class="search_location dropcheck" multiple ><option>Acrosome</option><option>Actin filaments</option></select>										</div>
																				<div class="searches inline ">
											Searches<br>
											<select tabindex="89" data-id="searches" class="search_searches dropcheck" multiple ><optgroup label="MULTILOCALIZATION"><option>Multilocalizing</option></optgroup><optgroup label="OTHER"><option>Main location</option><option>Additional location</option></optgroup></select>										</div>
										</div>
				<div data-id="cancer_de_ms_ptdb" class="field_cancer_de_ms_ptdb subSearchField hidden">										<div class="cancer inline ">
											Cancer<br>
											<select tabindex="100" data-id="cancer" class="search_cancer dropcheck" multiple ><option>Lymphoma</option></select>										</div>
										</div>
				<div data-id="sort_by" class="field_sort_by subSearchField hidden">										<div class="sort inline ">
											Column<br>
											<select tabindex="148" data-id="sort" class="search_sort dropselect"  ><option>Gene</option><option>Position</option></select>										</div>
										</div>				<div class="fieldButtons inline">
					<div class="inline">
						<br>
						<select><option>Not a field</option></select>
`;

describe('the search form', () => {
  it('is read field by field, with the parts of each', () => {
    expect([...readSearchForm(FORM)]).toEqual([
      ['gene_name', { name: 'gene_name', slots: [{ label: 'Gene name', multiple: false }] }],
      [
        'uniprot_keyword',
        {
          name: 'uniprot_keyword',
          slots: [
            {
              label: 'Category',
              multiple: false,
              values: ['Biological process', 'Molecular function', 'Disease'],
            },
            // Its values are loaded once a category is chosen.
            { label: 'Keyword', multiple: true },
          ],
        },
      ],
      [
        'subcell_location',
        {
          name: 'subcell_location',
          slots: [
            { label: 'Location', multiple: true, values: ['Acrosome', 'Actin filaments'] },
            {
              label: 'Searches',
              multiple: true,
              values: ['Multilocalizing', 'Main location', 'Additional location'],
            },
          ],
        },
      ],
    ]);
  });

  it('is missing from a page without one', () => {
    expect(() => readSearchForm('<html><body>Maintenance</body></html>')).toThrow(
      "HPA's home page has no search form.",
    );
    expect(() =>
      readSearchForm('<div data-id="gene_name" class="field_gene_name">Gene name</div>'),
    ).toThrow("HPA's search field gene_name has no parts.");
  });

  it('has option lists that name a value apart from its label, or with entities', () => {
    expect(
      readOptions(
        '<option>Any</option><option value="x &amp; y">X and Y</option><option selected>&lt;b&gt; &#39;&#x41;&#39;&nbsp;</option><option></option>',
      ),
    ).toEqual(['Any', 'x & y', "<b> 'A'"]);
    expect(readOptions('')).toEqual([]);
  });
});

describe('the column list', () => {
  const PAGE = `<table>
<tr>
<td>compress</td>
<td>yes,no</td>
</tr>
</table>
<table>
	<thead>
	<tr>
		<th>Column name</th>
		<th>Columns parameter value</th>
	</tr>
	</thead>
	<tbody>
			<tr>
			<td>Gene</td>
			<td>g</td>
		</tr>
				<tr>
			<td>Tissue Cell type Annotation (IH) - retina - ganglion cells </td>
			<td>ct_APE_retina</td>
		</tr>
				<tr>
			<td>Tissue Cell type Annotation (IH) - retina - inner nuclear layer</td>
			<td>ct_APE_retina</td>
		</tr>
				<tr>
			<td>Single nuclei brain RNA - Macrophages &amp; Monocytes [nCPM]</td>
			<td>Brain_sn_RNA_Macrophages_&amp;_Monocytes</td>
		</tr>
	</tbody>
</table>
<table>
<tr><td>Another</td><td>table</td></tr>
</table>`;

  it('has every header under its specifier, trimmed', () => {
    expect([...readColumnList(PAGE)]).toEqual([
      ['g', ['Gene']],
      [
        'ct_APE_retina',
        [
          'Tissue Cell type Annotation (IH) - retina - ganglion cells',
          'Tissue Cell type Annotation (IH) - retina - inner nuclear layer',
        ],
      ],
      [
        'Brain_sn_RNA_Macrophages_&_Monocytes',
        ['Single nuclei brain RNA - Macrophages & Monocytes [nCPM]'],
      ],
    ]);
  });

  it('is missing from a page without one', () => {
    expect(() => readColumnList('<table><tr><td>a</td><td>b</td></tr></table>')).toThrow(
      "HPA's data access page has no column list.",
    );
  });
});

describe('the value columns', () => {
  const { valueColumns } = BUNDLED_SNAPSHOT;
  const headed = (source: keyof typeof valueColumns, end: string) =>
    valueColumns[source].find(({ header }) => header.endsWith(end));

  it('are shown without a sample number in RNA', () => {
    expect(headed('tissue_rna', '- skin 1 [nTPM]')).toEqual({
      column: 't_RNA_skin_1',
      header: 'Tissue RNA - skin 1 [nTPM]',
      name: 'skin',
    });
  });

  it('are shown in lower case where one mass spectrometry name is not', () => {
    expect(headed('tissue_protein_ms', 'Stomach [Intensity]')?.name).toBe('stomach');
  });

  it('are taken apart for staining: tissue, sample, cell type, and structure', () => {
    expect(headed('tissue_protein_ihc', '- skin 1 - fibroblasts')).toEqual({
      column: 'ct_APE_skin',
      header: 'Tissue Cell type Annotation (IH) - skin 1 - fibroblasts',
      name: 'skin',
      sample: 1,
      cellType: 'fibroblasts',
    });
    expect(headed('tissue_protein_ihc', '- stomach 2 - glandular cells')).toMatchObject({
      name: 'stomach',
      sample: 2,
    });
    expect(headed('tissue_protein_ihc', '- skin - sweat ducts')).toEqual({
      column: 'ct_APE_skin',
      header: 'Tissue Cell type Annotation (IH) - skin - sweat ducts',
      name: 'skin',
      cellType: 'sweat ducts',
    });
    expect(headed('tissue_protein_ihc', '- colon - enterocytes - Microvilli')).toMatchObject({
      name: 'colon',
      cellType: 'enterocytes',
      structure: 'Microvilli',
    });
  });

  it('carry the cancer of a cell line, and brackets that belong to its name', () => {
    expect(headed('cell_line_rna', '- HuCC-T1 [nTPM]')).toEqual({
      column: 'cell_RNA_bile_duct_cancer',
      header: 'Cell line RNA - HuCC-T1 [nTPM]',
      name: 'HuCC-T1',
      group: 'Bile duct cancer',
    });
    expect(headed('cell_line_rna', '- BJ [Human fibroblast] [nTPM]')?.name).toBe(
      'BJ [Human fibroblast]',
    );
  });

  it('leave the tau score out', () => {
    const all = Object.values(valueColumns).flat();
    expect(all.filter(({ column }) => column.includes('_tau'))).toEqual([]);
    expect(all).toHaveLength(51 + 155 + 11 + 48 + 19 + 1206 + 20 + 27 + 281);
    expect(readTissueLevels(BUNDLED_SNAPSHOT.columns)).toHaveLength(59);
  });

  it('need the groups of the cell lines', () => {
    expect(() => readValueColumns(BUNDLED_SNAPSHOT.columns, ['Bile duct cancer'])).toThrow(
      'HPA lists no cell line group for cell_RNA_adrenocortical_cancer.',
    );
  });
});

describe('the table of genes', () => {
  const HEADER =
    'Gene\t"Gene synonym"\tEnsembl\t"Gene description"\tUniprot\tChromosome\t"Biological process"\t"Molecular function"\t"Disease involvement"\tAntibody\t"Reliability (IH)"';
  const SLC30A8 =
    'SLC30A8\t"ZnT-8, ZNT8"\tENSG00000164756\t"Solute carrier family 30 member 8"\tQ8IWU4\t8\t"Antiport, Ion transport"\t\t"Cancer-related genes, Diabetes mellitus"\t"HPA065953, HPA076165"\tEnhanced';
  const OR4F5 =
    'OR4F5\t\tENSG00000186092\t"Olfactory receptor family 4 subfamily F member 5"\t\t1\t\t\t\t\t';
  const table = (...rows: string[]) => `${[HEADER, ...rows].join('\n')}\n`;

  it('gives a gene for each line, with blank cells as empty lists', () => {
    const { genes } = readGeneTable(table(SLC30A8, OR4F5), []);
    expect([...genes]).toEqual([
      [
        'ENSG00000164756',
        {
          ensemblId: 'ENSG00000164756',
          symbol: 'SLC30A8',
          synonyms: ['ZnT-8', 'ZNT8'],
          uniprot: ['Q8IWU4'],
          description: 'Solute carrier family 30 member 8',
          antibodies: ['HPA065953', 'HPA076165'],
        },
      ],
      [
        'ENSG00000186092',
        {
          ensemblId: 'ENSG00000186092',
          symbol: 'OR4F5',
          synonyms: [],
          uniprot: [],
          description: 'Olfactory receptor family 4 subfamily F member 5',
          antibodies: [],
        },
      ],
    ]);
  });

  it('gives the keywords once each, in order, without the protein classes among them', () => {
    const second = SLC30A8.replace('ENSG00000164756', 'ENSG00000164757')
      .replace('Antiport, Ion transport', 'ion binding, Antiport')
      .replace('Diabetes mellitus', 'Epilepsy');
    expect(readGeneTable(table(SLC30A8, second), ['Cancer-related genes']).keywords).toEqual({
      disease: ['Diabetes mellitus', 'Epilepsy'],
      biological_process: ['Antiport', 'ion binding', 'Ion transport'],
      molecular_function: [],
    });
  });

  it('can have its columns in another order, and lines without an end', () => {
    const text =
      'Antibody\tEnsembl\tGene\tUniprot\tGene synonym\tDisease involvement\tMolecular function\tBiological process\tGene description\nHPA1\tENSG00000163631\tALB\tP02768\t\t\t\t\t"The ""main"" protein"';
    expect(readGeneTable(text, []).genes.get('ENSG00000163631')).toMatchObject({
      symbol: 'ALB',
      antibodies: ['HPA1'],
      description: 'The "main" protein',
    });
  });

  it('can lack the space after a comma', () => {
    const { genes } = readGeneTable(table(SLC30A8.replace('ZnT-8, ZNT8', 'ZnT-8,ZNT8')), []);
    expect(genes.get('ENSG00000164756')?.synonyms).toEqual(['ZnT-8', 'ZNT8']);
  });

  it.each([
    [
      'a column is gone',
      table(SLC30A8).replace('Uniprot', 'UniProtKB').replace('Antibody', 'Antibodies'),
      "HPA's gene table has no Uniprot or Antibody column.",
    ],
    ['a line is cut off', table(SLC30A8.slice(0, 60)), "A line of HPA's gene table is cut off."],
    [
      'a line has no gene',
      table(SLC30A8.replace('ENSG00000164756', 'ENSG164756')),
      "A line of HPA's gene table holds no gene.",
    ],
    ['no line is left', table(), "HPA's gene table is empty."],
  ])('is refused when %s', (_, text, message) => {
    expect(() => readGeneTable(text, [])).toThrow(message);
  });
});

describe('the release', () => {
  const page = (data: string) =>
    `<body>\n\t\t<script type="application/ld+json">\n\t\t${data}\n\t\t</script></body>`;

  it('is read from the linked data of the home page', () => {
    expect(
      readRelease(
        page(
          '{"@context":"http:\\/\\/schema.org","@type":"DataCatalog","version":"26.0","dateModified":"2026-11-11"}',
        ),
      ),
    ).toEqual({ version: '26.0', date: '2026-11-11' });
  });

  it.each([
    ['', 'no linked data'],
    [page('{"version":"26.0"}'), 'no date'],
    [page('{"version":"26.0","dateModified":"soon"}'), 'no real date'],
    [page('{"version":"../..","dateModified":"2026-11-11"}'), 'no version number'],
    [page('{"version":"26.0",'), 'cut-off data'],
    ['<script type="application/ld+json">{"version":"26.0"', 'no end of the data'],
  ])('is an error where the page has other data: %#', (html) => {
    expect(() => readRelease(html)).toThrow(
      "HPA's home page does not state its release the way it did.",
    );
  });

  it('names folders, and only its own', () => {
    const release = { version: '26.0', date: '2026-11-11' };
    expect(releaseKey(release)).toBe('26.0_2026-11-11');
    expect(parseReleaseKey('26.0_2026-11-11')).toEqual(release);
    expect(parseReleaseKey('26.0.1_2026-11-11')).toEqual({ ...release, version: '26.0.1' });
    for (const other of ['26.0', 'other', '.._2026-11-11', '26.0_2026-13-11', '26.0_2026-11-11x']) {
      expect(parseReleaseKey(other)).toBeUndefined();
    }
  });

  it('is told from one of the same version and another date, and sorted by date first', () => {
    const release = { version: '26.0', date: '2026-11-11' };
    expect(sameRelease(release, { ...release })).toBe(true);
    expect(sameRelease(release, { ...release, date: '2026-12-01' })).toBe(false);
    expect(sameRelease(release, { ...release, version: '26.1' })).toBe(false);
    const sorted = [
      { version: '9.0', date: '2027-01-01' },
      { version: '26.9', date: '2026-01-01' },
      { version: '26.10', date: '2026-01-01' },
      { version: '26.0', date: '2026-06-01' },
    ].sort(byNewest);
    expect(sorted.map(({ version }) => version)).toEqual(['9.0', '26.0', '26.10', '26.9']);
  });
});
