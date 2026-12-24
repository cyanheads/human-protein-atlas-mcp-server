# Developer Protocol

**Server:** human-protein-atlas-mcp-server
**Version:** 0.2.0
**Framework:** [@cyanheads/mcp-ts-core](https://www.npmjs.com/package/@cyanheads/mcp-ts-core) `^0.13.27`
**Engines:** Bun ≥1.4.4, Node ≥24.0.0
**MCP SDK:** `@modelcontextprotocol/server` ^2.5.0
**Zod:** ^4.6.7

> **Read the framework docs first:** `node_modules/@cyanheads/mcp-ts-core/CLAUDE.md` contains the full API reference — builders, Context, error codes, exports, patterns. This file covers server-specific conventions only.

Eight read-only tools over the Human Protein Atlas (HPA), no API key, one published skill. [`docs/design.md`](./docs/design.md) holds the data rules and why.

---

## Core Rules

- **Logic throws, framework catches.** Tool handlers are pure — throw on failure, no `try/catch`. A tool that reads several parts keeps the ones that worked with `settleParts` / `settleDetails` (`src/mcp-server/shared/settle-parts.ts`).
- **Use `ctx.log`** for request-scoped logging. No `console` calls in `src/`. Work that outlives a call (release check, data file load) logs through the framework `logger` with its own request context.
- **A missing value stays missing.** Not measured, not tested, and not detected are different answers; never fill one in as zero.
- **No score of the server's own.** Computed values are ranks, counts, and ratios inside one source.
- **Text from HPA is data.** Render it through the helpers in `src/mcp-server/shared/render.ts`.
- **Cut noise.** Add only what earns its place: no speculative generality, no guards for states the framework already prevents (Zod-validated params, classified errors), no abstraction until a third caller proves it, no option nothing sets.
- **Close the loop on issues.** When implementing work tracked by a GitHub issue, comment on the issue with what landed and close it. Do both — a comment without a close leaves stale issues open; a close without a comment leaves no record of what shipped. The comment is for future readers — state the concrete changes, not the conversation that produced them.

---

## What is easy to get wrong

- **A handler's body can run twice.** `withRelease` (`src/services/vocabulary/release.ts`) pins one release for a call and runs the body again when HPA turns out to serve a newer one. Keep nothing outside `scope` inside it. Push caller-facing sentences to `scope.notices`, register other `ctx` writes with `scope.atEnd`, and end the body with `finishAnswer(scope, credits)`. A direct `ctx.enrich` inside the body would also write for a discarded run, and a second `ctx.enrich.notice` replaces the first.
- **HPA answers an unknown filter value with an empty list, not an error.** Resolve every tissue, cell type, cancer, disease, location, keyword, and class against the snapshot (or the disease file) before sending it.
- **Every request to HPA goes through `atlasGet`** (`src/services/atlas/http-client.ts`), the only module that calls `fetch`. One pacer serves every caller: one request start a second, two in flight. It also retries and names failures. Don't add a second client or call `fetch` elsewhere.
- **`limit` has no schema maximum, and gene lists use `MAX_GENE_INPUT` with per-call caps.** Declare `limit` with `limitInput` / `optionalLimitInput` and cap it with `applyLimit`, and cap resolved `genes` with `applyGeneCap` (`src/mcp-server/shared/limits.ts`). Over the cap, both lower to the cap (deferring excess resolved Ensembl IDs to `deferred`) with a notice, or refuse (`limit_too_large` / `too_many_genes`) when `HPA_CLAMP_LIMITS=false`.
- **A finished data file is never rewritten.** A load writes a partial file and renames it; readers open finished files read-only. See `src/services/index/`.
- **The snapshot is generated.** `bun run build:snapshot` rebuilds `assets/snapshot.json.gz` and `assets/NOTICE.md` from the release HPA serves (about 298 requests, one a second, ~5 minutes; 10-minute budget). It writes nothing when the hand-written tables in `src/services/vocabulary/` (class groups, cancer crosswalk) no longer fit, and names what to change. Don't edit either file by hand.

---

## Patterns

### Tool

```ts
export const getSomethingTool = tool('hpa_get_something', {
  title: 'Get something',
  description: 'Read ... for up to 20 human genes ...',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    genes: geneListInput(20, 'Symbol, synonym, Ensembl gene ID, or UniProt accession.'),
  }),
  output: somethingOutput,           // in src/mcp-server/tools/<tool>/
  enrichment: baseEnrichment,        // release, credit, notice
  enrichmentTrailer: baseTrailer,
  errors: [/* every reason the call can fail with */],

  handler: (input, ctx) =>
    withRelease(ctx, async (scope) => {
      const asked = resolveGenes(scope.snapshot, input.genes);
      const rows = await readRows(scope, asked);
      scope.notices.push(...describeUnresolved(asked));
      finishAnswer(scope, ['protein_classes']);
      return { genes: rows, ...unresolvedGenes(asked) };
    }),

  format: (result) => [{ type: 'text', text: renderSomething(result) }],
});
```

`format()` renders every output field: clients read either `structuredContent` or `content[]`, and both must carry the same data. Register the tool in `src/mcp-server/tools/definitions/index.ts`.

Optional inputs use the helpers in `src/mcp-server/shared/schemas.ts`, which read a blank string or an all-blank object as unset. A gene that doesn't resolve never fails a batch: it goes to `candidates` or `not_found`.

### Server config

`src/config/server-config.ts` parses `HPA_INDEX_DIR` and `HPA_CLAMP_LIMITS` with `parseEnvConfig` on first use; `setup()` in `src/index.ts` calls it so a bad value fails at start. Booleans use `z.stringbool()`, never `z.coerce.boolean()`. A new variable also goes into `.env.example`, `server.json`, `manifest.json`, `.claude-plugin/plugin.json`, `.codex-plugin/mcp.json` (`env_vars`), and the README.

### Entry point

`src/index.ts` calls `createApp()` with `name` and `title` (both the bare repo name), `tools`, `skills: 'skills'`, `sessionMode: 'stateless'`, `usageReporting`, server `instructions`, `setup`, and `teardown`, which stops a release check, closes the data files, and disposes the pacer.

---

## Context

| Property | Use here |
|:---------|:---------|
| `ctx.log` | Request-scoped logging. Also sent to the client, so treat it as client-visible. |
| `ctx.enrich` | `release`, `credit`, `notice`, and the search tools' `applied_filters` and `sorted_by`. Written by `withRelease` and `finishAnswer`, or through `scope.atEnd`. |
| `ctx.fail` | Throws a reason from the tool's `errors[]`. |
| `ctx.signal` | The caller's cancellation. Each call also has a 50 s budget (`scope.budget`). |

---

## Errors

Handlers throw — the framework catches, classifies, and formats.

Each tool declares its contract inline in `errors: [{ reason, code, when, recovery, retryable?, thrownBy? }]`; don't extract a shared array. A handler throws with `ctx.fail(reason, …)`. A service throws with `data: { reason }` and the entry is marked `thrownBy: 'service'`; the framework then adds the declared `recovery` and `retryable`. The reasons for upstream failures come from `src/services/atlas/failures.ts`, and those for data files from `src/services/index/load-failure.ts`.

The text a client shows holds only the message and the recovery, so a recovery that says "named in this error" needs that name in the message too.

---

## Structure

```text
src/
  index.ts                  # createApp() entry point
  config/
    server-config.ts        # HPA_INDEX_DIR, HPA_CLAMP_LIMITS
  mcp-server/
    shared/                 # inputs, limits, credits, caveats, rendering, enrichment
    tools/
      definitions/          # *.tool.ts and index.ts
      <tool>/               # each tool's output schema, rows, and text
  services/
    atlas/                  # requests, retries, cache, search API, gene records, pictures
    vocabulary/             # release snapshot, names and genes, cancers, search clauses, release changes
    index/                  # the nine data files: download, load, query
    expression/             # staining levels and ranked values
    gene-search/            # filters, limits, order, why nothing matched
    cancer/                 # which evidence covers a cancer
    plasma/                 # the comparison behind a plasma question
    cell-lines/             # cell-line group resolution, TCGA cohorts, ranking, expression fetch
    reference/              # topics of hpa_list_reference
  utils/                    # small shared helpers
assets/                     # bundled snapshot and its notice
scripts/build-snapshot.ts   # writes assets/
skills/human-protein-atlas-guide/SKILL.md
tests/                      # by area (services, shared, tools, …); helpers/ fakes HPA, fixtures/ holds captured answers
```

Tests fake `fetch` only (`tests/helpers/fake-atlas.ts`): a request nothing answers fails the test. `tests/helpers/tool-bench.ts` runs a tool the way a client does. SQLite and the filesystem are real.

---

## Naming

| What | Convention | Example |
|:-----|:-----------|:--------|
| Files | kebab-case with suffix | `get-gene.tool.ts` |
| Tool names | `hpa_` prefix, snake_case | `hpa_get_gene` |
| Directories | kebab-case | `src/services/gene-search/` |
| Descriptions | Single string or template literal, no `+` concatenation | `'Read expression values.'` |

---

## Skills

Two skill trees live at the project root, written for different readers:

| Tree | For | Written by |
|:-----|:----|:-----------|
| `framework-skills/` | The agent developing this server | the `maintenance` sync; don't edit by hand |
| `skills/` | The agents that install the server and call its tools: `human-protein-atlas-guide` | this repo |

Development skills are modular instructions. Read them directly when a task matches — e.g., `framework-skills/add-tool/SKILL.md` when adding a tool. `bun run list-skills` prints the full registry. Their directory is deliberately not `skills/`: Claude Code and Codex auto-load a plugin's root `skills/`.

The published skill reaches plugin installs and the `.mcpb` bundle as-is, ships in the npm package and the Docker image, and reaches MCP clients through `createApp({ skills: 'skills' })`. `lint:packaging` validates the tree. When a tool's behavior changes, check the skill's gates against it.

**Agent skill directory:** Copy `framework-skills/` into the directory your agent discovers (Claude Code: `.claude/skills/`, others: equivalent). After framework updates, run the `maintenance` skill — Phase B re-syncs the agent directory.

Skills used most here:

| Skill | Purpose |
|:------|:--------|
| `add-tool` | Scaffold a new tool definition |
| `add-service` | Scaffold a new service integration |
| `add-test` | Scaffold a test file for a tool or service |
| `add-skill` | Author a skill published in root `skills/` |
| `field-test` | Exercise tools with real inputs, report issues |
| `tool-defs-analysis` | Read-only audit of definition language |
| `security-pass` | Audit for MCP-flavored security gaps |
| `code-simplifier` | Cleanup against `git diff` |
| `polish-docs-meta` | Docs, README, metadata, agent protocol |
| `git-wrapup` | Version bump, changelog, commit stack, release PR |
| `release-pr-review` | Review pass on an open release PR |
| `release-and-publish` | Merge, tag, push, npm, MCP Registry, GitHub Release, Docker |
| `maintenance` | Adopt upstream changes, sync skills |
| `report-issue-local` / `report-issue-framework` | File an issue here or against `@cyanheads/mcp-ts-core` |
| `api-config`, `api-context`, `api-errors`, `api-linter`, `api-testing`, `api-utils`, `api-telemetry` | Framework reference |

---

## Commands

**Runtime:** Scripts use Bun's native TypeScript execution — `bun run <cmd>` is the standard invocation. `npm run <cmd>` also works (npm delegates to bun).

| Command | Purpose |
|:--------|:--------|
| `bun run build` | Compile TypeScript |
| `bun run rebuild` | Clean + build |
| `bun run build:snapshot` | Write `assets/snapshot.json.gz` and `assets/NOTICE.md` from the release the Human Protein Atlas serves now (about 298 requests, one a second, ~5 minutes) |
| `bun run clean` | Remove build artifacts |
| `bun run devcheck` | Lint + format + typecheck + security + changelog sync |
| `bun run audit:fix` | `bun audit fix` — upgrade vulnerable packages to the lowest safe version within existing ranges (`--dry-run` previews, `--latest` rewrites ranges). First response when `devcheck` flags a transitive advisory; then `bun update <name>`, then `bun dedupe` |
| `bun run audit:refresh` | Delete `bun.lock` and reinstall. Last resort after `audit:fix`, `bun update <name>`, and `bun dedupe` — re-resolves every ranged dep (the framework pin included) and rewrites the lockfile as `lockfileVersion: 2` |
| `bun run lint:mcp` | Run the MCP definition linter standalone (rule catalog: `api-linter` skill) |
| `bun run lint:packaging` | Packaging surface checks — `package.json` `author`, `server.json`/`manifest.json` env-var parity, `.mcpbignore` coverage, plugin manifests, the published `skills/` tree (run by devcheck) |
| `bun run list-skills` | Print the skill registry |
| `bun run tree` | Generate directory structure doc |
| `bun run format` | Auto-fix formatting (safe fixes only) |
| `bun run format:unsafe` | Also apply Biome's unsafe autofixes — review the diff; they can change behavior |
| `bun run test` | Run tests (Vitest — use `bun run test`, not `bun test`); `bun run test:coverage` adds a coverage report |
| `bun run start:stdio` | Production mode (stdio) |
| `bun run start:http` | Production mode (HTTP) |
| `bun run changelog:build` | Regenerate `CHANGELOG.md` from `changelog/*.md` |
| `bun run changelog:check` | Verify `CHANGELOG.md` is in sync (used by devcheck) |
| `bun run bundle` | Build, pack, and clean a `.mcpb` for one-click Claude Desktop install |
| `bun run release:github` | Create the GitHub Release from an annotated tag — enforces the `v<VERSION>: <subject>` title, attaches the `.mcpb` bundle |

**CI is one file.** `.github/workflows/codeql.yml` is the only GitHub Actions workflow: CodeQL is GitHub-owned end to end, and the file runs only while the repo's CodeQL *default setup* is turned off. Verification — `devcheck`, tests, the release gates — runs locally; don't add a workflow that re-runs it.

---

## Bundling

`bun run bundle` produces a `.mcpb` extension bundle for one-click install in Claude Desktop. `mcpb pack` reads `.mcpbignore`, not `.gitignore`, so every root path the bundle must not ship — source, tests, docs, caches, logs, agent docs, plugin manifests, gitignored local files — needs a root-anchored line there (`/docs/`, never `docs/`, which also strips `node_modules/*/docs/`); `lint:packaging` names each missing or unanchored line. Root `skills/` and `assets/` ship on purpose. The pack step is followed by `scripts/clean-mcpb.ts`, which prunes dev dependencies and strips dependency-shipped agent docs, platform-specific native bindings, build output, and test suites from `node_modules/`. `better-sqlite3` stays portable there: its Node-API binaries are in `prebuilds/`. MCPB is stdio-only.

**Adding an env var requires both files:** `server.json` (registry discovery, `environmentVariables[]`) and `manifest.json` (bundle install UX, `mcp_config.env` + `user_config`). `lint:packaging` (run by `devcheck`) verifies the env var names match, that every `user_config` option is wired into `mcp_config.env` as `"X": "${user_config.X}"` (the host substitutes nothing else — `"${X}"` reaches the server as that literal string), and that an optional string option carries `"default": ""`.

---

## Changelog

Directory-based, grouped by minor series via the `.x` semver-wildcard convention. Source of truth: `changelog/<major.minor>.x/<version>.md` (e.g. `changelog/0.1.x/0.1.1.md`) — one file per release, shipped in the npm package. At release, author the per-version file with a concrete version and date, then run `bun run changelog:build` to regenerate the rollup. `changelog/template.md` is a **pristine format reference** — never edited or moved; read it for the frontmatter + section layout when scaffolding. `CHANGELOG.md` is a **navigation index** (header + link + summary per version), regenerated by `bun run changelog:build` — devcheck hard-fails on drift; never hand-edit it.

Each per-version file opens with YAML frontmatter:

```markdown
---
summary: "One-line headline, ≤350 chars"  # required — powers the rollup index
breaking: false                            # optional — true flags breaking changes
security: false                            # optional — true ONLY for a source-code security fix, never a dependency CVE bump
---

# 0.1.1 — YYYY-MM-DD
...
```

`breaking: true` renders a `· ⚠️ Breaking` badge — use it when consumers must update code on upgrade (signature changes, removed APIs, config renames). `security: true` renders a `· 🛡️ Security` badge and pairs with a `## Security` body section — set it only for a security fix in this server's *own source code*, never for a routine dependency or transitive CVE bump (record those under `## Dependencies`). When both are set, badges render `· ⚠️ Breaking · 🛡️ Security`.

`agent-notes` is an optional free-form field for maintenance agents processing the release downstream. Content here won't appear in the rendered CHANGELOG — it's consumed by agents running the `maintenance` skill. Use it for adoption instructions that don't fit the human-facing sections: new files to create, fields to populate, one-time migration steps. Omit entirely when there's nothing to say.

**Section order:** the Keep a Changelog sequence — Added, Changed, Deprecated, Removed, Fixed, Security — then `Dependencies` last. Include only sections with entries — don't ship empty headers.

**Tag annotations** render as GitHub Release bodies via `--notes-from-tag`. They must be structured markdown — never a flat comma-separated string. Subject omits the version number (GitHub prepends it). See `changelog/template.md` for the full format reference.

---

## Publishing

**Every release goes through a release PR, straight-through** — `git-wrapup`'s "Release PR mode", mode `straight-through`. One run: `git-wrapup` lands the commit stack on `release/<version>`, pushes it, and opens the PR (title = the release commit subject, body = the release digest: theme line, `## Changes`, `## Gates`, changelog link last); `release-and-publish` then fast-forwards `main` locally with `git merge --ff-only`, creates the tag on `main`'s tip, pushes `main` and the tag, deletes the branch, and publishes. A caller's brief may run a given release as `gated` instead — a `release-pr-review` pass on the open PR before `release-and-publish`. **Never merge through the GitHub UI or `gh pr merge`**: squash and rebase-merge are disabled in the repo settings because both rewrite the stack (rebase-merge also strips the SSH signatures), and a merge commit breaks the linear history.

---

## Imports

```ts
// Framework — z is re-exported, no separate zod import needed
import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';

// Server's own code — via path alias
import { withRelease } from '@/services/vocabulary/release.js';
```

---

## Checklist

- [ ] Zod schemas: all fields have `.describe()`, only JSON-Schema-serializable types (no `z.custom()`, `z.date()`, `z.bigint()`, `z.symbol()`, `z.void()`, `z.map()`, `z.set()`, `z.function()`, `z.nan()`; no `.transform()` in `output`, though one in `input` lists as its input type)
- [ ] Optional inputs read blank values from form-based clients as unset (the `optional*` helpers do)
- [ ] JSDoc `@fileoverview` + `@module` on every file
- [ ] `ctx.log` for logging
- [ ] Handlers throw on failure — error factories or `ctx.fail`, no try/catch
- [ ] Nothing written to `ctx` from a handler body except through `scope` and `finishAnswer`
- [ ] `format()` renders all data — `structuredContent` and `content[]` carry the same data
- [ ] Normalization and `format()` preserve uncertainty; no fact is fabricated from missing HPA data
- [ ] Tests include a sparse case with omitted HPA fields
- [ ] Registered in `src/mcp-server/tools/definitions/index.ts`
- [ ] Tests use the helpers in `tests/helpers/`, or `createMockContext()` from `@cyanheads/mcp-ts-core/testing`
- [ ] Plugin manifests (`plugin.json`, `mcp.json`, `.codex-plugin/`, `.claude-plugin/`) match `package.json`; every user-supplied variable is in `.codex-plugin/mcp.json` `env_vars` and in `.claude-plugin/plugin.json` `userConfig`, never written as `""`
- [ ] Any new root dev path has a root-anchored line in `.mcpbignore`; `bun run bundle` and `lint:packaging` pass
- [ ] If the published skill changes: `lint:packaging` passes, and every gate and identifier claim in it matches live tool behavior
- [ ] `bun run devcheck` passes
