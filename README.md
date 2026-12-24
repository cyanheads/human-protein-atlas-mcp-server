<div align="center">
  <h1>@cyanheads/human-protein-atlas-mcp-server</h1>
  <p><b>Find where human genes and proteins are expressed, how specific that expression is, and what the evidence shows, antibody staining images included, from the Human Protein Atlas via MCP. STDIO or Streamable HTTP.</b>
  <div>7 Tools • 1 Skill</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.1.1-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/human-protein-atlas-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.5.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/human-protein-atlas-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/human-protein-atlas-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.4.4-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/human-protein-atlas-mcp-server/releases/latest/download/human-protein-atlas-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22human-protein-atlas-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fhuman-protein-atlas-mcp-server%22%5D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

---

## Overview

The [Human Protein Atlas](https://www.proteinatlas.org) (HPA) maps where human protein-coding genes are expressed, as RNA and as protein: tissues, single-cell types, brain regions, immune cells, cell lines, places inside the cell, cancers, and blood plasma. This server reads its published measurements, classifications, and staining pictures. You can ask it:

- Is CYP3A4 a good marker for liver? (Its RNA is highest in liver, 4.46 times the next tissue, small intestine, in release 26.0.)
- Which predicted membrane proteins are elevated in pancreatic islet cells and seen at the plasma membrane?
- Where in the cell is this protein, and how reliable is the antibody behind that?
- Which plasma proteins change in ovarian cancer, and against which comparison group?
- Show me the staining for this gene in liver.

Answers hold HPA's values with their units, its classes and reliability labels, links to the gene's page in that release, and the citations for the data returned. Pictures come back as images. Gene lists accept symbols, synonyms, Ensembl gene IDs, and UniProt accessions; a name that fits several genes returns the candidates instead of a guess.

This is research data. It is not for diagnosis, treatment decisions, or any other clinical use, and it covers human protein-coding genes only: no other species, non-coding genes, genetic variants, or a person's own results.

Runs as a stdio process or a local Streamable HTTP server. No API key is needed. Ships the `human-protein-atlas-guide` agent skill (`skill://human-protein-atlas-guide/SKILL.md`), which MCP clients read for how to judge a marker, check antibody evidence, and quote survival, tumor, and plasma results.

This project is not affiliated with or endorsed by the Human Protein Atlas.

### Tools

| Tool | Description |
|:---|:---|
| `hpa_search_genes` | Find genes by name, by where they are expressed or located, by cancer association, or by protein class, or annotate a gene list |
| `hpa_get_gene` | Profile up to 20 genes: what each is, how HPA classifies it, and the antibody evidence |
| `hpa_get_expression` | Read RNA and protein values for up to 50 genes, and see how a named tissue or cell type ranks |
| `hpa_get_images` | Show the staining pictures for one gene, with HPA's reading of them |
| `hpa_get_cancer_evidence` | Read survival association, tumor-versus-normal protein, tumor staining, and cancer RNA class |
| `hpa_search_disease_proteins` | Find plasma proteins that change in a disease, or the diseases in which a protein changes |
| `hpa_list_reference` | List accepted names, what the labels mean, and which release and data files are in use |

### What a first call costs

The package includes a snapshot of release 26.0's gene names and vocabulary, so names are checked without a request to HPA. Most answers are read from HPA's API as you ask, and the first call also asks which release HPA serves. Seven of HPA's data files are downloaded only when a call first needs them:

| Call | Downloads once per release | Size: download, then on disk |
|:---|:---|:---|
| `hpa_search_genes`, `hpa_get_images` | nothing | |
| `hpa_get_gene` | protein partners, for the `interactions` section | 0.3 MB, 2.8 MB |
| `hpa_get_expression` | one file for each of `tissue_rna_hpa`, `tissue_rna_gtex`, `tissue_rna_fantom` you name in `sources` | 4.6 to 7.7 MB, 10 to 17 MB each |
| `hpa_get_cancer_evidence`, for `staining` (read by default) | tumor staining | 1.5 MB, 7.8 MB |
| `hpa_get_cancer_evidence`, for `tumor_vs_normal` (read by default) | tumor-against-normal protein | 1.6 MB, 5.2 MB |
| `hpa_search_disease_proteins`, and `hpa_list_reference` with topic `diseases` | plasma disease profiles | 7.7 MB, 55 MB |

All seven come to 30 MB downloaded and about 115 MB on disk. A call that needs a file waits for it: a few seconds for one file, and about 16 s on an Apple silicon Mac for the three separate RNA datasets together. If the call runs out of time first, it fails with `data_loading`, the download goes on, and you repeat the call. Files are kept in `HPA_INDEX_DIR`, by default a `human-protein-atlas-mcp-server` folder in your cache folder that all sessions share.

The server sends HPA at most one request a second, so a call that needs several (pictures, or gene records) takes a few seconds: about 9 s for eight pictures, and about 16 s for the tumor staining of 20 genes, which reads each gene's record. A `hpa_search_genes` call whose only filter is `value_limits` reads every gene and takes about 20 s. Each tool call has 50 s.

## Capability reference

### `hpa_search_genes` <sub>tool</sub>

- Filters combine with AND, and at least one is required: `query`, `genes` (up to 1,000), `elevated_in` (up to 5 places, with `level` `any`, `enriched`, `group_enriched`, `enhanced`, or `highest`), `value_limits` (up to 10), `protein_class` (up to 5), `keyword`, `location` with `location_role` (`any`, `main`), `secreted_to`, `stained_cell_type`, `prognostic`, `tumor_protein`, and `advanced_query` (HPA's own search string)
- `value_limits` takes `min` and `max` in the source's unit, or `min_level` and `max_level` (`not_detected`, `low`, `medium`, `high`) for `tissue_protein_ihc`. A gene not measured at a place never passes, and `unmeasured_excluded` counts them
- `sort` is `value`, `specificity`, `relevance`, or `gene`; `show_classes` picks the classes returned, `tissue_rna` and `cell_type_rna` by default
- `limit` defaults to 25, at most 1,000; continue with `next_offset`
- A search with no matches is a success, and `filter_counts` can say what each filter matches alone

---

### `hpa_get_gene` <sub>tool</sub>

- `genes` (1 to 20). Returns identity, protein classes, specificity classes in every HPA resource, location in the cell with its reliability, published blood concentration, antibody IDs, and staining reliability
- `sections`: `staining`, `subcellular`, `antibodies`, `isoforms`, `orthologs`, `interactions`. The first five genes get sections; the rest are listed in `deferred`
- `antibodies` gives validation by assay and `also_targets`, the other genes an antibody detects. A section that can't be read is listed in `sections_unavailable`

---

### `hpa_get_expression` <sub>tool</sub>

- `genes` (1 to 50) across `sources`: `tissue_rna` (default), `tissue_rna_hpa`, `tissue_rna_gtex`, `tissue_rna_fantom`, `cell_type_rna`, `brain_region_rna`, `brain_cell_type_rna`, `immune_cell_rna`, `cell_line_rna`, `tissue_protein_ms`, `cell_type_protein_ms`, `tissue_protein_ihc`
- `focus` (up to 20 tissue, cell type, or cell line names) returns each one's rank, the next name, and the fold over it. With `focus`, the default sources are every source that has a focus name, apart from the three separate RNA datasets
- `limit` is names per gene and source, highest first: default 10, `0` for the focus alone, and at most 20,000 values per call
- Each source has its own unit (nTPM, nCPM, mass-spectrometry intensity, staining level). Compare inside one source. `caveats` states what applies to the answer

---

### `hpa_get_images` <sub>tool</sub>

- One `gene`, and `kind`: `tissue` (default), `cancer`, `cell` (immunofluorescence), `multiplex`, or `western_blot`
- `names`, `antibody`, `level` (`tissue` and `cancer`), `channel` (`cell` and `multiplex`), `all_samples`, and `size` (`medium`, `full`)
- `limit` defaults to 4, at most 8. It is one picture per call with `size: full`, for whole multiplex samples, and for HPA's representative cell pictures; a full picture can be over 1 MB of base64
- Each picture arrives as an image block and as `data` in the structured result, with the antibody, its reliability, and HPA's reading. That reading covers every sample of a tissue or patient, not the one picture shown

---

### `hpa_get_cancer_evidence` <sub>tool</sub>

- `genes` (1 to 20), an optional `cancer` (a plain name or a dataset's label), and `evidence`: `survival`, `tumor_vs_normal`, `staining`, `rna` (all four by default)
- Survival results carry cohort (TCGA or validation), verdict, direction, and log-rank p, and `methods` states how the cutoff was chosen. An association is not a treatment guide
- Tumor staining is counts of patients with a named antibody; other antibodies' counts are in `other_antibodies`
- Cancers a dataset lacks are listed in `not_covered`

---

### `hpa_search_disease_proteins` <sub>tool</sub>

- `disease` (one of 72 conditions), `genes` (up to 100), or both
- `control`: `healthy`, `class`, or `all_other`. Unset, it is `healthy` when the request has any healthy row, else `all_other`, and `applied_control` says which
- `platform` (`any`, `olink`, `somascan`), `direction` (`any`, `up`, `down`), and `max_adjusted_p` (default 0.05)
- One row per assay with log2 fold change and adjusted p. Olink and SomaScan fold changes are on different scales. `limit` defaults to 25, at most 1,000

---

### `hpa_list_reference` <sub>tool</sub>

- `topic` (required): `sources`, `tissues`, `cell_types`, `brain`, `immune_cells`, `cell_lines`, `cancers`, `diseases`, `protein_classes`, `keywords`, `locations`, `multiplex`, `classification_rules`, `reliability_labels`, `search_fields`, `data_status`, `licences`, `bulk_files`
- `filter` by words in a name; `limit` defaults to 50, at most 1,000
- `data_status` reports the release and each data file's state; `bulk_files` links HPA's downloads for whole-genome work

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

Human Protein Atlas-specific:

- Tissue, cell type, cancer, disease, and location names are matched locally before anything is sent, because HPA's API answers an unknown value with an empty list
- When HPA publishes a new release, the server reads its names (about 7 MB) and uses them; data files load again as calls need them. It asks again when the last answer is over 10 minutes old
- One queue for all requests to HPA: one a second, two in flight

Agent-friendly output:

- Every response states the HPA release and a credit line for the data in it, and gene results link the release's page
- A missing value is left out and never returned as zero: not measured, not tested, and not detected stay distinct
- Each gene comes with its description, and `also_synonym_of` names other genes that go by the same symbol, as `TTF1` does for the lung marker TTF-1 (`NKX2-1`)
- Unknown filter names fail with the nearest accepted values; ambiguous genes come back under `candidates`, unknown ones under `not_found`
- A part that fails is reported beside the parts that worked (`sources_unavailable`, `evidence_unavailable`, `sections_unavailable`, `unavailable`)
- A `limit` over a tool's cap is lowered with a notice

## Getting started

Add it to Claude Code:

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

Requires Node.js 24 or later, or Bun 1.4.4 or later. For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

All variables are optional.

| Variable | Description | Default |
|:---|:---|:---|
| `HPA_INDEX_DIR` | Folder for downloaded data files and refreshed name lists, up to about 120 MB per release. | this server's folder in your cache folder (`~/Library/Caches`, `$XDG_CACHE_HOME` or `~/.cache`, `%LOCALAPPDATA%`) |
| `HPA_CLAMP_LIMITS` | Lower a `limit` over a tool's cap to the cap and say so. Set to `false` to refuse the call instead. | `true` |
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

The volume keeps the downloaded files across containers. The image defaults to HTTP transport, stateless session mode, and logs to `/var/log/human-protein-atlas-mcp-server`. To run it over stdio from an MCP client, use `"command": "docker"` with `"args": ["run", "-i", "--rm", "-e", "MCP_TRANSPORT_TYPE=stdio", "-v", "hpa-data:/usr/src/app/.mirror", "ghcr.io/cyanheads/human-protein-atlas-mcp-server:latest"]`. To build locally, `docker build -t human-protein-atlas-mcp-server .`; OpenTelemetry peer dependencies are installed by default, and `--build-arg OTEL_ENABLED=false` omits them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/index.ts` | `createApp()` entry point. |
| `src/mcp-server` | Tool definitions (`tools/definitions/*.tool.ts`), each tool's output and text, and shared helpers. |
| `src/services/atlas` | Requests to HPA: pacing, retries, cache, search API, gene records, pictures. |
| `src/services/vocabulary` | The release snapshot, gene and name resolution, search clauses, release changes. |
| `src/services/index` | Downloads, loads, and queries the seven data files. |
| `src/services` (others) | Logic behind gene search, expression, cancer evidence, plasma, and the reference topics. |
| `src/config` | Server-specific environment variables, validated with Zod. |
| `assets/` | The bundled release snapshot and its notice. |
| `scripts/` | Build and maintenance scripts, including `build-snapshot.ts`, which writes `assets/`. |
| `skills/` | The published `human-protein-atlas-guide` agent skill, served over MCP and shipped in the package, the `.mcpb` bundle, and the Docker image. |
| `tests/` | Unit, integration, and fuzz tests. |

[`docs/design.md`](https://github.com/cyanheads/human-protein-atlas-mcp-server/blob/main/docs/design.md) records the data rules and the reasons behind them.

## Development guide

See [`CLAUDE.md`/`AGENTS.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for request-scoped logging
- Register new tools in `src/mcp-server/tools/definitions/index.ts`
- A value HPA doesn't publish stays absent; never fill it in
- Every request to HPA goes through `src/services/atlas/http-client.ts`

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

The code is licensed under the Apache 2.0 License. See the [LICENSE](./LICENSE) file.

The data is not covered by that license. The bundled snapshot and the data the server returns come from the Human Protein Atlas, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cite it as Uhlén M et al., Tissue-based map of the human proteome, Science 2015, [doi:10.1126/science.1260419](https://doi.org/10.1126/science.1260419), together with the page of the gene or picture used and any publication the response's credit line names. Parts that HPA draws from other sources, such as GTEx, TCGA, UniProt, and IUPHAR, carry their own terms; `hpa_list_reference` with topic `licences` lists them. [`assets/NOTICE.md`](./assets/NOTICE.md) covers the bundled snapshot.
