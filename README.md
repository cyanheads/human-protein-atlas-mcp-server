<div align="center">
  <h1>@cyanheads/human-protein-atlas-mcp-server</h1>
  <p><b>Search the Human Protein Atlas for gene and protein expression by tissue and cell type, antibody staining images, cancer evidence, and plasma protein changes in disease via MCP. STDIO or Streamable HTTP.</b>
  <div>8 Tools • 1 Skill</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.2.1-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/human-protein-atlas-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.5.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/human-protein-atlas-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/human-protein-atlas-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.4.4-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/human-protein-atlas-mcp-server/releases/latest/download/human-protein-atlas-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22human-protein-atlas-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fhuman-protein-atlas-mcp-server%22%5D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://human-protein-atlas.caseyjhand.com/mcp](https://human-protein-atlas.caseyjhand.com/mcp)

</div>

---

## Overview

See where a human gene is expressed across 51 tissues, 155 cell types, and over 1,200 cell lines, from the [Human Protein Atlas](https://www.proteinatlas.org) (HPA). Vet a marker gene, shortlist surface targets that spare heart and liver, or view antibody staining images. No API key needed.

Research data only, not for diagnosis or treatment decisions.

### Tools

| Tool | Description |
|:---|:---|
| `hpa_search_genes` | Find genes by expression, place in the cell, cancer association, protein class, or name, or annotate a gene list |
| `hpa_get_expression` | Read RNA and protein values for up to 50 genes, and rank a tissue or cell type against all the others |
| `hpa_get_gene` | Profile up to 20 genes: what each is, how HPA classifies it, and the antibody evidence |
| `hpa_get_images` | Show a gene's staining pictures in tissues, tumors, and cells, with HPA's reading of them |
| `hpa_get_cancer_evidence` | Read survival association, tumor-versus-normal protein, tumor staining, and cancer RNA class |
| `hpa_search_disease_proteins` | Find plasma proteins that change in a disease, or the diseases in which a protein changes |
| `hpa_find_cell_lines` | Find cell lines of a cancer group with metadata, TCGA tumor similarity, and optional gene expression |
| `hpa_list_reference` | List the names the other tools accept, what HPA's labels mean, and the release in use |

Ships an agent skill, [`human-protein-atlas-guide`](./skills/human-protein-atlas-guide/SKILL.md), on judging markers and quoting the evidence.

## Capability reference

### `hpa_search_genes` <sub>tool</sub>

- Filters join with AND, and at least one is required. By gene: `query`, `genes` (up to 1,000), `protein_class` (up to 5), `keyword`
- By place: `elevated_in` (up to 5), `value_limits` (a minimum or maximum at up to 10 places), `location` in the cell, `secreted_to`, `stained_cell_type`
- By cancer: `prognostic` for survival, with each cohort's result on the row, and `tumor_protein` for tumor against normal tissue, with the fold changes. `advanced_query` takes HPA's own search string and validates closed-list and parent-dependent fields locally (only 5 single-slot free-text fields stay unchecked)
- 25 genes per page by default, up to 1,000, sorted by `value`, `specificity`, `relevance`, `survival`, `tumor_protein`, or `gene`; continue with `next_offset`
- `unmeasured_excluded` counts the genes a value limit left out because HPA never measured them there

---

### `hpa_get_expression` <sub>tool</sub>

- Up to 50 resolved genes per call from one or more `sources` (excess Ensembl IDs go to `deferred`). Compare values inside one source only: units and scales differ
- `focus` ranks up to 20 tissues, cell types, or cell lines against all the others, with the highest other name and the fold over it. A group such as Brain counts as its highest member
- With `focus` and no `sources`, a call reads every source that has one of the names, except the separate HPA, GTEx, and FANTOM5 datasets
- `limit` is names per gene and source: 10 by default, `0` for the focus alone, and at most 20,000 values per call

Coverage in release 26.0:

| `sources` | Holds | Unit |
|:---|:---|:---|
| `tissue_rna` (default) | 51 tissues, the higher of HPA and GTEx for each | nTPM |
| `tissue_rna_hpa`, `tissue_rna_gtex`, `tissue_rna_fantom` | The separate datasets, with 40, 28, and 46 tissues | nTPM |
| `cell_type_rna` | 155 single-cell types | nCPM |
| `brain_region_rna` | 11 brain regions | nTPM |
| `brain_cell_type_rna` | 48 brain cell types | nCPM |
| `immune_cell_rna` | 18 blood cell types and total PBMC | nTPM |
| `cell_line_rna` | 1,206 cell lines | nTPM |
| `tissue_protein_ms`, `cell_type_protein_ms` | Mass spectrometry of 20 tissues and 27 cell types from one female donor | intensity |
| `tissue_protein_ihc` | Antibody staining of 59 tissues, read by eye | staining level |

---

### `hpa_get_gene` <sub>tool</sub>

- Up to 20 resolved genes per call (excess Ensembl IDs go to `deferred`), each with its protein classes, specificity classes, expression clusters (each carrying a ready-to-use `search` string for `hpa_search_genes`), place in the cell, published blood concentration, antibody IDs, and reliability scores
- `sections` adds `staining`, `subcellular`, `antibodies`, `isoforms`, `orthologs`, or `interactions` (paged at 25 consensus partners per gene by default via `partner_limit` and `partner_offset`, up to 1,000) for the first five genes; remaining genes are listed in `deferred`

---

### `hpa_get_images` <sub>tool</sub>

- One `gene` and a `kind`: `tissue` (default), `cancer`, `cell`, `multiplex`, or `western_blot`. Narrow it with `names`, `antibody`, `level`, or `channel`
- 4 pictures per call by default, up to 8. Always one with `size: "full"` (it can be over 1 MB of base64), for whole multiplex samples, and for HPA's representative cell pictures
- Each picture arrives as an image block and as base64 `data`, with its antibody, the antibody's reliability, and HPA's reading of the whole tissue or patient
- A tumor picture shows one patient; `patients_by_level` counts every patient of that cancer HPA read with the antibody. `all_samples` pages through the rest

---

### `hpa_get_cancer_evidence` <sub>tool</sub>

- Up to 20 resolved genes per call and an optional `cancer`. `limit` defaults to 5 when `cancer` is omitted and 20 when `cancer` is set (capped at 20); remaining resolved genes are returned in `deferred`
- `evidence` is `survival`, `tumor_vs_normal`, `staining`, `rna`, or by default all four
- Survival results carry `cohort`, `verdict`, `direction`, and the log-rank p. Staining results are patient counts for one named antibody, with the gene's others in `other_antibodies`
- `methods` says how to read each kind of evidence, and `not_covered` lists the kinds that have no data on the cancer

---

### `hpa_search_disease_proteins` <sub>tool</sub>

- `disease` (one of 72 conditions), `genes` (up to 100 resolved per call; excess Ensembl IDs go to `deferred`), or both. Filter by `platform` (`olink`, `somascan`), `direction`, and `max_adjusted_p` (0.05 by default for `fold_change` and `adjusted_p`; omitted under `importance` unless passed)
- `control` is `healthy`, `class`, or `all_other`. Unset, it is `healthy` when HPA has any healthy row for the request, else `all_other`; `applied_control` says which
- `sort` orders inside each platform and Olink `panel` (`Explore 1536` or `Explore HT`) by `fold_change`, `adjusted_p`, or `importance`. Pass `min_platforms` (2 or 3) with `disease` to find proteins replicating in the same direction (adjusted p < 0.05, |log2 fold change| ≥ 0.5) across Olink Explore 1536, Olink Explore HT, and SomaScan under `all_other`, paged by protein
- One row per assay with log2 fold change, adjusted p, Olink `panel` when applicable, and `model_runs` (100 for Explore 1536, 10 for Explore HT and SomaScan), 25 per page by default, up to 1,000. Olink Explore 1536, Olink Explore HT, and SomaScan fold changes come from separate cohorts and scales

---

### `hpa_find_cell_lines` <sub>tool</sub>

- `cancer` (one of HPA's 30 cell-line groups, including Non-cancerous and Uncategorized; narrower cancer names and TCGA codes also resolve to their broader group with a notice) and optional `genes` (up to 10 resolved per call; excess Ensembl IDs go to `deferred`)
- Returns cell line metadata (subtype, primary/metastasis origin, patient, collection site, Cellosaurus ID), TCGA primary-tumor similarity rankings across 26 cohorts (`rank`, `enrichment_score`, `correlation`), and optional nTPM expression across the group in one search call
- Optional `compare_to` picks a TCGA study code or full name for ranking (omitted, pre-selects the cohort matching a narrower `cancer` input when applicable); `sort` orders by `rank`, `expression`, or `name`. 25 lines per page by default, up to 1,000; continue with `next_offset`

---

### `hpa_list_reference` <sub>tool</sub>

- `topic` is required. Names to pass: `sources`, `tissues`, `cell_types`, `brain`, `immune_cells`, `cell_lines`, `cancers`, `diseases`, `protein_classes`, `keywords`, `locations`, `multiplex`, `search_fields` (includes slot definitions and parent-dependent values)
- Labels, terms, and status: `classification_rules`, `reliability_labels`, `licences`, `bulk_files` (HPA's own downloads, including cell line metadata and TCGA tumor comparisons), `data_status` (the release and data files in use)
- `filter` takes words in a name; 50 entries per page by default, up to 1,000

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

Human Protein Atlas-specific:

- Over 20,000 human protein-coding genes, by symbol, synonym, Ensembl gene ID, or UniProt accession. Other species and non-coding genes are not covered
- For a protein name from a paper, pass the gene symbol: CDH1 for E-cadherin
- A misspelled tissue, cell type, cancer, or disease fails with the nearest accepted names. HPA's own API answers one with an empty list
- Nine data files download on first use, about 30 MB in all and about 115 MB on disk. They hold the three separate RNA datasets, tumor staining, tumor-versus-normal protein, protein partners, plasma disease profiles, cell line metadata (`rna_cell_lines`), and cell-line TCGA tumor comparisons (`rna_cell_line_tcga_comparison`)
- A call that has to download can take up to 20 seconds. If it fails with `data_loading`, the download is still running, so repeat the call
- Requests to HPA start at most one a second, shared by all callers. Eight pictures take about 9 seconds, and a search by `value_limits` alone about 20
- Follows HPA's releases: when a new one is out, the server switches to it without an update

Agent-friendly output:

- Provenance on every response: the HPA `release` and a `credit` line for the data in it, with a `page_url` to cite on each gene or picture
- Missing data stays missing: a value HPA never measured is left out, never returned as zero, and `not_detected` is a result of its own
- Ambiguous genes are never guessed: a name in a list that fits several comes back under `candidates`, and an unknown one under `not_found`, beside the genes that resolved
- Graceful partial failure: what could not be read is listed with the reason in `sources_unavailable`, `sections_unavailable`, `evidence_unavailable`, or `unavailable`, beside the parts that worked

## Getting started

Connect to the hosted instance, no install:

```sh
claude mcp add --transport http human-protein-atlas-mcp-server https://human-protein-atlas.caseyjhand.com/mcp
```

Or run it locally. Add it to Claude Code:

```sh
claude mcp add human-protein-atlas-mcp-server -- npx -y @cyanheads/human-protein-atlas-mcp-server
```

For other clients, add this to the MCP config file:

```json
{
  "mcpServers": {
    "human-protein-atlas-mcp-server": {
      "command": "npx",
      "args": ["-y", "@cyanheads/human-protein-atlas-mcp-server"]
    }
  }
}
```

Requires Node.js 24 or later. For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

Every variable is optional.

| Variable | Description | Default |
|:---|:---|:---|
| `HPA_INDEX_DIR` | Folder for downloaded data files and refreshed name lists, up to about 120 MB per release. | `human-protein-atlas-mcp-server` in your user cache folder |
| `HPA_CLAMP_LIMITS` | Lower a `limit` or gene list over a tool's cap to the cap and say so. Set to `false` to refuse the call instead. | `true` |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_HOST` | Host for the HTTP server. | `127.0.0.1` |
| `MCP_HTTP_PORT` | Port for the HTTP server. | `3010` |
| `MCP_HTTP_ENDPOINT_PATH` | HTTP endpoint path. | `/mcp` |
| `MCP_SESSION_MODE` | HTTP session mode: `stateless`, `stateful`, or `auto`. | `stateless` |
| `MCP_AUTH_MODE` | Auth mode: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_LOG_LEVEL` | Log level (`debug`, `info`, `warning`, `error`, etc.). | `info` |
| `LOGS_DIR` | Directory for log files (Node.js only). A relative path resolves against the application root, which for an installed server is the server package's own directory. | `<app-root>/logs` |
| `OTEL_ENABLED` | Enable [OpenTelemetry instrumentation](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry). | `false` |
| `MCP_USAGE_REPORTING` | **Off unless set to `true`.** Opt in to a daily summary of tool-call counts, failure types, and latency, sent to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for every server setting and the common framework overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

Requires [Bun v1.4.4](https://bun.sh/) or higher (or Node.js v24+).

- **Clone and install**:

  ```sh
  git clone https://github.com/cyanheads/human-protein-atlas-mcp-server.git
  cd human-protein-atlas-mcp-server && bun install
  cp .env.example .env   # optional: every setting has a default
  ```

- **Build and run the production version**:

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:http
  # or
  bun run start:stdio
  ```

- **Run checks and tests**:

  ```sh
  bun run devcheck  # Lints, formats, type-checks, and more
  bun run test      # Runs the test suite
  ```

### Docker

```sh
docker run --rm -p 127.0.0.1:3010:3010 -v hpa-data:/usr/src/app/.mirror ghcr.io/cyanheads/human-protein-atlas-mcp-server:latest
```

The volume keeps the downloaded files across containers. The image defaults to HTTP transport, stateless session mode, and logs to `/var/log/human-protein-atlas-mcp-server`.

To run it over stdio from an MCP client, use `"command": "docker"` with `"args": ["run", "-i", "--rm", "-e", "MCP_TRANSPORT_TYPE=stdio", "-v", "hpa-data:/usr/src/app/.mirror", "ghcr.io/cyanheads/human-protein-atlas-mcp-server:latest"]`.

To build locally, `docker build -t human-protein-atlas-mcp-server .`; OpenTelemetry peer dependencies are installed by default — build with `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/index.ts` | `createApp()` entry point. |
| `src/mcp-server/tools` | Tool definitions (`definitions/*.tool.ts`), and each tool's output schema, rows, and text. |
| `src/mcp-server/shared` | Inputs, limits, credits, caveats, and rendering the tools share. |
| `src/services/atlas` | Requests to HPA: pacing, retries, cache, search API, gene records, pictures. |
| `src/services/vocabulary` | The release snapshot, gene and name resolution, search clauses, release changes. |
| `src/services/index` | Downloads, loads, and queries the nine data files. |
| `src/services/gene-search`, `expression`, `cancer`, `plasma`, `cell-lines`, `reference` | The logic behind one tool each. |
| `src/config` | Server-specific environment variables, validated with Zod. |
| `assets/` | The bundled release snapshot and its notice. |
| `scripts/` | Build and maintenance scripts, including `build-snapshot.ts`, which writes `assets/`. |
| `skills/` | The published `human-protein-atlas-guide` agent skill, served over MCP and shipped in the package, the `.mcpb` bundle, and the Docker image. |
| `docs/` | [`design.md`](https://github.com/cyanheads/human-protein-atlas-mcp-server/blob/main/docs/design.md): the data rules, what each tool returns, and why. |
| `tests/` | Unit, integration, and fuzz tests, grouped by area. |

## Development guide

See [`CLAUDE.md`/`AGENTS.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for request-scoped logging
- Register new tools in `src/mcp-server/tools/definitions/index.ts`
- Every request to HPA goes through `src/services/atlas/http-client.ts`
- Wrap HPA's answers: validate raw → normalize to domain type → return output schema; never fabricate missing fields

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

This project is licensed under the Apache 2.0 License. See the [LICENSE](./LICENSE) file for details.

The data has its own license. The names bundled in the package ([`assets/NOTICE.md`](./assets/NOTICE.md)) and the data the server returns come from the Human Protein Atlas under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Parts from GTEx, TCGA, UniProt, and others carry their own terms, which `hpa_list_reference` lists under topic `licences`.

When you use the data, cite:

- Uhlén M et al., Science 2015, [doi:10.1126/science.1260419](https://doi.org/10.1126/science.1260419)
- The HPA page of the gene or picture, and any publication named in the response's `credit`

This project is not affiliated with or endorsed by the Human Protein Atlas.
