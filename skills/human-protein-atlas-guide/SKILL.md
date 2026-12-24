---
name: human-protein-atlas-guide
description: Gates and workflows for the hpa_* tools over the Human Protein Atlas. Covers judging a marker gene, finding a target that spares other tissues, checking the antibody evidence behind a location, reading staining pictures, and quoting survival, tumor, and plasma results. Use before saying that a gene is specific to a tissue or cell type, absent from one, at the cell surface, prognostic, or changed in a disease.
license: Apache-2.0
metadata:
  author: "cyanheads"
  version: "1.0"
---

## Scope

The tools cover human protein-coding genes: RNA and protein across tissues, cell types, brain regions, immune cells, and cell lines, places inside the cell, antibody evidence with its pictures, tumors, and blood plasma in disease. They don't cover other species, non-coding genes, genetic variants, or a person's own results.

## Identifiers

| ID | Comes from | Goes to |
|:---|:-----------|:--------|
| Ensembl gene ID | every gene row, `candidates` included | every `genes` input, and `gene` in `hpa_get_images` |
| Antibody ID, such as HPA076165 | `hpa_get_gene`, `hpa_get_images`, tumor staining in `hpa_get_cancer_evidence` | `antibody` in `hpa_get_images` |
| Names of tissues, cell types, cancers, diseases | `hpa_list_reference` | filters and `focus` |

- Some names fit several genes: synonyms such as PSA and p21, and a few symbols that have two or three Ensembl records (MATR3, PRODH, TBCE). They come back under `candidates` with nothing chosen. Pick by description, and repeat with the Ensembl ID.
- HPA knows a gene by its symbol, synonyms, and full name, and often not by the protein name a paper uses. E-cadherin is CDH1, α-SMA ACTA2, and claudin-18.2 CLDN18: pass the symbol. A name under `not_found` says nothing about what HPA holds on the gene.
- A symbol can be the everyday name of another protein. TTF1 is a gene, and the lung marker TTF-1 is NKX2-1. Compare `description` with what was meant, and read `also_synonym_of`, which names the other genes.
- Values are listed by tissue and specificity classes by tissue group. Colon has its own RNA value, but its class is Intestine, which it shares with duodenum, rectum, and small intestine. Say which one a claim rests on.
- A name can exist in one source and not in another. "Beta cells" is a cell type in multiplex staining only; the single-cell data has pancreatic islet cells as one type.

## Gates

**Before calling a gene specific,** read `next_name` and `fold_over_next` for it in `tissue_rna` and in `cell_type_rna`. "Enriched" means at least four times any other name. It doesn't mean absent elsewhere, and a class alone says nothing about the runner-up.

**Before reading protein as the place it is made,** check `secretome_location`. A secreted protein can be found in tissues that only receive it, so give the RNA more weight there.

**Before saying a gene is absent somewhere,** tell three answers apart: a value below the detection cutoff, `not_detected` in staining, and no value at all, which means nobody measured it. RNA below 1 and no staining are separate evidence. Name the one you have.

**Before saying a protein is at the cell surface,** report both kinds of evidence. `predicted_membrane` comes from the sequence, and `stained_plasma_membrane` from antibody pictures. The first without the second leaves the place unconfirmed.

**Before relying on a location or a staining level,** read the reliability score, its basis, and the validation for that assay. One Uncertain antibody doesn't support a location. `also_targets` lists other genes the same antibody detects.

**When a claim rests on one antibody,** look at its pictures. In normal tissue the level describes the whole tissue, and in a tumor all of that patient's pictures (`pictures_read`), so the one shown can look weaker or stronger. Give HPA's reading, and keep anything you see yourself apart from it.

**Staining and RNA aren't two independent confirmations.** HPA reads staining with the RNA data in view.

**Compare numbers inside one source.** nTPM, nCPM, and mass-spectrometry intensity are different scales, and so are Olink and SomaScan fold changes.

**Before quoting survival,** give the cohort and the limit in `methods`: the cutoff between the patient groups was chosen to give the smallest p-value. Call a result validated only when `strength` says so. It is an association, not a treatment guide.

**Report tumor staining as counts of patients with a named antibody,** never as percentages: at most 12 were read for each cancer. The counts HPA publishes for a gene are from one antibody, and `other_antibodies` can disagree completely. If they do, say so. To show those tumors, pass the same `antibody_id` to `hpa_get_images`, which can default to another antibody.

**With every plasma fold change, name the comparison and the platform.** The same protein can differ between healthy controls and all other diseases. A disease outside the list, or a protein no assay covers, is unknown, not unchanged.

## Workflows

### Is this gene a good marker?

1. Read expression with the tissue and the cell type in `focus`, and look at rank, runner-up, and fold in each source.
2. Check the protein: mass spectrometry, then staining, where `as_strong_elsewhere` counts the entries of other tissues at that level or higher. An entry is a cell type in a tissue, so the count can pass the number of tissues.
3. Read the antibody section of the gene's profile. If the staining rests on one antibody, show its pictures.
4. Give the answer per source, and say where RNA and protein disagree.

### A target that spares certain tissues

1. Search with the place it should be high in, the protein class or location, and a value limit for each tissue to spare. An RNA limit and a staining limit are separate filters: use both for a tissue that matters.
2. Read `unmeasured_excluded`. Those genes weren't shown to be absent or present in the spared tissue, and they are not in the list.
3. If nothing is left, the notice names the filter that removed the most. Say what loosening it would let in.
4. For the few best genes, read the cancer evidence if it is a tumor question, then the expression over all tissues, and show the staining in the tissue that matters most.

### From a disease to the proteins and where they are made

1. Search plasma changes for the disease, and note which comparison was used. Rank inside one platform.
2. Pass the top genes to `hpa_search_genes` to see their classes, and which are secreted to blood.
3. Read expression for the secreted ones to find the tissue that makes them. A protein that isn't secreted may be in plasma because cells were damaged.

### Annotating a gene list

Pass the whole list to `hpa_search_genes` as `genes`, with `limit` at the length of the list. Then deal with `candidates` and `not_found` before counting anything: a gene missing from the rows is not a gene without expression.
