# Data in this folder

`snapshot.json.gz` holds data from the Human Protein Atlas, release 26.0 of 2026-11-11: https://v26.proteinatlas.org. It is licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). The license of this server's code does not cover it.

**Citation:** Uhlén M et al. Tissue-based map of the human proteome. Science 2015. https://doi.org/10.1126/science.1260419

**Contents:** the symbol, synonyms, Ensembl ID, UniProt accessions, description, and antibody IDs of 20,162 genes; keywords; the columns of the atlas's search API; the fields of its search form with the values they accept, including dependent search-form option lists; and the names of its multiplex staining panels, tissues, and cell types.

**Changes:** these fields were selected from the atlas's pages, its search-form endpoints, and its file proteinatlas.tsv and encoded as JSON. The search fields this server does not support were left out.

**UniProt:** the accessions and keywords come from UniProt (https://www.uniprot.org), licensed under CC BY 4.0.

`scripts/build-snapshot.ts` in the server's repository writes both files.
