---
name: human-protein-atlas-guide
description: Gates and workflows for the hpa_* tools over the Human Protein Atlas. Covers judging a marker gene, finding a target that spares other tissues, checking the antibody evidence behind a location, reading staining pictures, choosing a cell line model, and quoting survival, tumor, and plasma results. Use before saying that a gene is specific to a tissue or cell type, absent from one, at the cell surface, prognostic, or changed in a disease.
license: Apache-2.0
metadata:
  author: "cyanheads"
  version: "1.3"
---

## Scope

The tools cover human protein-coding genes: RNA and protein across tissues, cell types, brain regions, immune cells, and cell lines (with TCGA primary-tumor similarity), places inside the cell, antibody evidence with its pictures, tumors, and blood plasma in disease. They don't cover other species, non-coding genes, genetic variants, or a person's own results.

## Identifiers

| ID | Comes from | Goes to |
|:---|:-----------|:--------|
| Ensembl gene ID | every gene row, `candidates` included | every `genes` input, and `gene` in `hpa_get_images` |
| Antibody ID, such as HPA076165 | `hpa_get_gene`, `hpa_get_images`, tumor staining in `hpa_get_cancer_evidence` | `antibody` in `hpa_get_images` |
| Names of tissues, cell types, cancers, cell-line groups, diseases | `hpa_list_reference` | filters, `focus`, and `cancer` in `hpa_find_cell_lines` |
| TCGA study code or name | `available_comparisons` in `hpa_find_cell_lines` | `compare_to` in `hpa_find_cell_lines` |

- Some names fit several genes: synonyms such as PSA and p21, and a few symbols that have two or three Ensembl records (MATR3, PRODH, TBCE). They come back under `candidates` with nothing chosen. Pick by `description` for a shared synonym such as PSA, by `uniprot` accession for one symbol with several records, or pass all listed Ensembl IDs in one list call when HPA does not distinguish them.
- HPA knows a gene by its symbol, synonyms, and full name, and often not by the protein name a paper uses. E-cadherin is CDH1, α-SMA ACTA2, and claudin-18.2 CLDN18: pass the symbol. A name under `not_found` says nothing about what HPA holds on the gene.
- A symbol can be the everyday name of another protein. TTF1 is a gene, and the lung marker TTF-1 is NKX2-1. Compare `description` with what was meant, and read `also_synonym_of`, which names the other genes.
- Values are listed by tissue and specificity classes by tissue group. Colon has its own RNA value, but its class is Intestine, which it shares with duodenum, rectum, and small intestine. Say which one a claim rests on. In `focus`, a group such as Brain or Intestine counts as its highest member, named in `highest_member`, and is ranked against the tissues outside it.
- A name can exist in one source and not in another. "Beta cells" is a cell type in multiplex staining only; the single-cell data has pancreatic islet cells as one type.

## Gates

**Before calling a gene specific,** read `next_name` and `fold_over_next` for it in `tissue_rna` and in `cell_type_rna`. "Enriched" means at least four times any other name. It doesn't mean absent elsewhere, and a class alone says nothing about the runner-up.

**Before reading protein as the place it is made,** check `secretome_location`. A secreted protein can be found in tissues that only receive it, so give the RNA more weight there.

**Before saying a gene is absent somewhere,** tell three answers apart: a value below the detection cutoff, `not_detected` in staining, and no value at all, which means nobody measured it. RNA below 1 and no staining are separate evidence. Name the one you have.

**Before saying a protein is at the cell surface,** report both kinds of evidence. `predicted_membrane` comes from the sequence, and `stained_plasma_membrane` from antibody pictures. The first without the second leaves the place unconfirmed.

**Before relying on a location or a staining level,** read the reliability score, its basis, and the validation for that assay. One Uncertain antibody doesn't support a location. `also_targets` lists other genes the same antibody detects.

**When a claim rests on one antibody,** look at its pictures. In normal tissue the level describes the whole tissue, and in a tumor all of that patient's pictures (`pictures_read`), so the one shown can look weaker or stronger. A tumor picture is of one patient: judge the cancer by `patients_by_level`, not by the picture. Give HPA's reading, and keep anything you see yourself apart from it.

**Staining and RNA aren't two independent confirmations.** HPA reads staining with the RNA data in view.

**Compare numbers inside one source.** nTPM, nCPM, and mass-spectrometry intensity are different scales, and so are Olink `Explore 1536`, Olink `Explore HT`, and SomaScan fold changes — each comes from a separate cohort and scale.

**Before quoting survival,** give the cohort and the limit in `methods`: the cutoff between the patient groups was chosen to give the smallest p-value. Call a result validated only when `strength` says so, and when one cohort is prognostic and the other isn't, say both. It is an association, not a treatment guide.

**Report tumor staining as counts of patients with a named antibody,** never as percentages: at most 12 were read for each cancer. The counts HPA publishes for a gene are from one antibody, and `other_antibodies` can disagree completely. If they do, say so. To show those tumors, pass the same `antibody_id` to `hpa_get_images`, which can default to another antibody.

**With every plasma fold change, name the comparison, the platform, and `panel` when present.** The same protein can differ between healthy controls and all other diseases, and Olink `Explore 1536` and `Explore HT` are separate cohorts. When quoting `model_selected_in`, give it against `model_runs` (100 for `Explore 1536`, 10 for `Explore HT` and SomaScan), and note that `Explore HT` and SomaScan models compared each disease against healthy controls even though their rows are labeled `all_other`. When sorting by `importance`, read `model_selected_in` and `adjusted_p` beside `model_importance`: `importance` drops the default `max_adjusted_p` cutoff unless given, and a high importance from one run can still have a high adjusted p. Under `min_platforms`, `total`, `limit`, and `offset` count proteins, and `not_measured_on` names profiled technologies that lack the protein. A disease outside the list, or a protein no assay covers, is unknown, not unchanged.

**Before recommending a cell line model,** check both TCGA tumor similarity in `comparisons` and target-gene `expression`. Narrower cancer names (such as melanoma or glioblastoma) resolve to a broader HPA cell-line group, so check `disease_subtype` on each line. A top-ranked tumor match can express zero target RNA, and uncompared groups (such as Lymphoma or Non-cancerous) have empty `comparisons`. For multi-cohort groups, note `compared_to` and check `available_comparisons` rather than assuming which subtype was ranked.

## Workflows

### Is this gene a good marker?

1. Read expression with the tissue and the cell type in `focus`, and look at rank, runner-up, and fold in each source.
2. Check the protein: mass spectrometry, then staining, where `as_strong_elsewhere` counts the entries of other tissues at that level or higher. An entry is a cell type in a tissue, so the count can pass the number of tissues.
3. Read the antibody section of the gene's profile. If the staining rests on one antibody, show its pictures.
4. Give the answer per source, and say where RNA and protein disagree.

### A target that spares certain tissues

1. Search with the place it should be high in, the protein class or location, and a value limit for each tissue to spare. An RNA limit and a staining limit are separate filters: use both for a tissue that matters.
2. Read `unmeasured_excluded`. Those genes weren't shown to be absent or present in the spared tissue, and they are not in the list.
3. If nothing is left, the notice says which limits the genes failed, or how many genes each filter matches alone. Loosen the one that blocks, and say what that lets in.
4. For the few best genes, read the cancer evidence if it is a tumor question, then the expression over all tissues, and show the staining in the tissue that matters most.

### From a disease to the proteins and where they are made

1. Search plasma changes for the disease, and note which comparison was used. Rank inside one platform and Olink `panel` with `sort` (`fold_change`, `adjusted_p`, or `importance`), or pass `min_platforms` (2 or 3) to find proteins replicating in the same direction across technologies under `all_other`.
2. Pass the top genes to `hpa_search_genes` to see their classes, and which are secreted to blood.
3. Read expression for the secreted ones to find the tissue that makes them. A protein that isn't secreted may be in plasma because cells were damaged.

### Choosing a cell line model

1. Call `hpa_find_cell_lines` with the cancer group and target `genes` to inspect TCGA tumor similarity alongside nTPM `expression`.
2. When a group spans several TCGA cohorts, check `available_comparisons` and pass `compare_to` to rank against the subtype of interest.
3. For uncompared groups, or when target expression overrides overall transcriptome similarity, sort by `expression` and check metadata before picking a line.

### Annotating a gene list

Pass the whole list to `hpa_search_genes` as `genes`, with `limit` at the length of the list. Then deal with `candidates` and `not_found` before counting anything: a gene missing from the rows is not a gene without expression.
