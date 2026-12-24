# human-protein-atlas-mcp-server - Directory Structure

Generated on: 2026-12-24 20:10:31

```text
human-protein-atlas-mcp-server/
├── .claude-plugin/
│   └── plugin.json
├── .codex-plugin/
│   ├── mcp.json
│   └── plugin.json
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   ├── config.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── codeql.yml
│   ├── CODE_OF_CONDUCT.md
│   ├── CONTRIBUTING.md
│   ├── FUNDING.yml
│   └── SECURITY.md
├── .vscode/
│   ├── extensions.json
│   └── settings.json
├── assets/
│   ├── NOTICE.md
│   └── snapshot.json.gz
├── changelog/
│   ├── 0.1.x/
│   ├── 0.2.x/
│   └── template.md
├── docs/
│   └── design.md
├── framework-skills/
│   ├── add-app-tool/
│   │   └── SKILL.md
│   ├── add-prompt/
│   │   └── SKILL.md
│   ├── add-resource/
│   │   └── SKILL.md
│   ├── add-service/
│   │   └── SKILL.md
│   ├── add-skill/
│   │   └── SKILL.md
│   ├── add-test/
│   │   └── SKILL.md
│   ├── add-tool/
│   │   └── SKILL.md
│   ├── api-auth/
│   │   └── SKILL.md
│   ├── api-canvas/
│   │   └── SKILL.md
│   ├── api-config/
│   │   └── SKILL.md
│   ├── api-context/
│   │   └── SKILL.md
│   ├── api-errors/
│   │   └── SKILL.md
│   ├── api-linter/
│   │   └── SKILL.md
│   ├── api-mirror/
│   │   └── SKILL.md
│   ├── api-services/
│   │   ├── references/
│   │   │   ├── graph.md
│   │   │   ├── llm.md
│   │   │   └── speech.md
│   │   └── SKILL.md
│   ├── api-telemetry/
│   │   └── SKILL.md
│   ├── api-testing/
│   │   └── SKILL.md
│   ├── api-utils/
│   │   ├── references/
│   │   │   ├── formatting.md
│   │   │   ├── parsing.md
│   │   │   └── security.md
│   │   └── SKILL.md
│   ├── api-workers/
│   │   └── SKILL.md
│   ├── code-simplifier/
│   │   └── SKILL.md
│   ├── design-mcp-server/
│   │   └── SKILL.md
│   ├── field-test/
│   │   └── SKILL.md
│   ├── git-wrapup/
│   │   └── SKILL.md
│   ├── maintenance/
│   │   └── SKILL.md
│   ├── orchestrations/
│   │   ├── workflows/
│   │   │   ├── field-test-fix.md
│   │   │   ├── fix-wrapup-release.md
│   │   │   ├── greenfield-build.md
│   │   │   └── maintenance-release.md
│   │   └── SKILL.md
│   ├── polish-docs-meta/
│   │   ├── references/
│   │   │   ├── agent-protocol.md
│   │   │   ├── package-meta.md
│   │   │   ├── readme.md
│   │   │   └── server-json.md
│   │   └── SKILL.md
│   ├── release-and-publish/
│   │   └── SKILL.md
│   ├── release-pr-review/
│   │   └── SKILL.md
│   ├── report-issue-framework/
│   │   └── SKILL.md
│   ├── report-issue-local/
│   │   └── SKILL.md
│   ├── security-pass/
│   │   └── SKILL.md
│   ├── setup/
│   │   └── SKILL.md
│   ├── techniques/
│   │   ├── references/
│   │   │   └── outline-on-overflow.md
│   │   └── SKILL.md
│   └── tool-defs-analysis/
│       └── SKILL.md
├── scripts/
│   ├── build-changelog.ts
│   ├── build-snapshot.ts
│   ├── build.ts
│   ├── check-dependency-specifiers.ts
│   ├── check-docs-sync.ts
│   ├── check-framework-antipatterns.ts
│   ├── check-skill-versions.ts
│   ├── check-skills-sync.ts
│   ├── clean-mcpb.ts
│   ├── clean.ts
│   ├── devcheck.ts
│   ├── install-otel.ts
│   ├── lint-mcp.ts
│   ├── lint-packaging.ts
│   ├── list-skills.ts
│   ├── prune-musl-packages.ts
│   ├── release-github.ts
│   └── tree.ts
├── skills/
│   └── human-protein-atlas-guide/
│       └── SKILL.md
├── src/
│   ├── config/
│   │   └── server-config.ts
│   ├── mcp-server/
│   │   ├── shared/
│   │   │   ├── caveats.ts
│   │   │   ├── credits.ts
│   │   │   ├── enrichment.ts
│   │   │   ├── gene-classes.ts
│   │   │   ├── gene-tables.ts
│   │   │   ├── limits.ts
│   │   │   ├── render.ts
│   │   │   ├── schemas.ts
│   │   │   ├── secretome.ts
│   │   │   ├── settle-parts.ts
│   │   │   ├── survival.ts
│   │   │   └── tumor-changes.ts
│   │   └── tools/
│   │       ├── cancer/
│   │       │   ├── evidence-output.ts
│   │       │   ├── evidence-rows.ts
│   │       │   ├── evidence-text.ts
│   │       │   └── read-evidence.ts
│   │       ├── cell-lines/
│   │       │   ├── cell-lines-output.ts
│   │       │   └── cell-lines-text.ts
│   │       ├── definitions/
│   │       │   ├── find-cell-lines.tool.ts
│   │       │   ├── get-cancer-evidence.tool.ts
│   │       │   ├── get-expression.tool.ts
│   │       │   ├── get-gene.tool.ts
│   │       │   ├── get-images.tool.ts
│   │       │   ├── index.ts
│   │       │   ├── list-reference.tool.ts
│   │       │   ├── search-disease-proteins.tool.ts
│   │       │   └── search-genes.tool.ts
│   │       ├── disease/
│   │       │   ├── disease-output.ts
│   │       │   └── disease-text.ts
│   │       ├── expression/
│   │       │   ├── expression-output.ts
│   │       │   ├── expression-rows.ts
│   │       │   ├── expression-text.ts
│   │       │   ├── gaps.ts
│   │       │   └── read-expression.ts
│   │       ├── gene/
│   │       │   ├── gene-notices.ts
│   │       │   ├── gene-output.ts
│   │       │   ├── gene-profile.ts
│   │       │   ├── gene-sections.ts
│   │       │   ├── gene-text.ts
│   │       │   └── read-genes.ts
│   │       ├── images/
│   │       │   ├── gaps.ts
│   │       │   ├── image-rows.ts
│   │       │   ├── images-output.ts
│   │       │   ├── images-text.ts
│   │       │   └── read-page.ts
│   │       ├── reference/
│   │       │   ├── data-status.ts
│   │       │   ├── reference-output.ts
│   │       │   └── reference-text.ts
│   │       └── search/
│   │           ├── page-genes.ts
│   │           ├── search-output.ts
│   │           ├── search-rows.ts
│   │           └── search-text.ts
│   ├── services/
│   │   ├── atlas/
│   │   │   ├── body-readers.ts
│   │   │   ├── call-budget.ts
│   │   │   ├── cell-pictures.ts
│   │   │   ├── column-values.ts
│   │   │   ├── failures.ts
│   │   │   ├── gene-record.ts
│   │   │   ├── http-client.ts
│   │   │   ├── multiplex-pictures.ts
│   │   │   ├── picture-selection.ts
│   │   │   ├── pictures.ts
│   │   │   ├── record-parser.ts
│   │   │   ├── record-pictures.ts
│   │   │   ├── record-readings.ts
│   │   │   ├── record-xml.ts
│   │   │   ├── response-cache.ts
│   │   │   ├── search-api.ts
│   │   │   ├── search-rows.ts
│   │   │   ├── search-url.ts
│   │   │   ├── shared-loads.ts
│   │   │   ├── tissue-pictures.ts
│   │   │   └── types.ts
│   │   ├── cancer/
│   │   │   ├── evidence-plan.ts
│   │   │   └── gene-evidence.ts
│   │   ├── cell-lines/
│   │   │   ├── find-cell-lines.ts
│   │   │   ├── group-resolver.ts
│   │   │   └── tcga-studies.ts
│   │   ├── expression/
│   │   │   ├── ranking.ts
│   │   │   ├── reading-plan.ts
│   │   │   └── staining.ts
│   │   ├── gene-search/
│   │   │   ├── class-filters.ts
│   │   │   ├── find-genes.ts
│   │   │   ├── no-matches.ts
│   │   │   ├── place-values.ts
│   │   │   ├── plan-search.ts
│   │   │   ├── sort-plan.ts
│   │   │   ├── text-search.ts
│   │   │   └── value-limits.ts
│   │   ├── index/
│   │   │   ├── archive-loader.ts
│   │   │   ├── cell-line-reader.ts
│   │   │   ├── disease-names.ts
│   │   │   ├── disease-reader.ts
│   │   │   ├── file-loaders.ts
│   │   │   ├── file-refused.ts
│   │   │   ├── index-file.ts
│   │   │   ├── index-folder.ts
│   │   │   ├── index-queries.ts
│   │   │   ├── index-store.ts
│   │   │   ├── load-failure.ts
│   │   │   ├── load-file.ts
│   │   │   ├── sqlite.ts
│   │   │   ├── types.ts
│   │   │   └── zip-reader.ts
│   │   ├── plasma/
│   │   │   ├── comparison.ts
│   │   │   ├── disease-name.ts
│   │   │   └── explain-answer.ts
│   │   ├── reference/
│   │   │   ├── cancer-topic.ts
│   │   │   ├── disease-topic.ts
│   │   │   ├── field-topic.ts
│   │   │   ├── name-topics.ts
│   │   │   ├── read-topic.ts
│   │   │   ├── reference-entry.ts
│   │   │   └── source-topic.ts
│   │   └── vocabulary/
│   │       ├── advanced-query.ts
│   │       ├── antibody-targets.ts
│   │       ├── cancer-crosswalk.ts
│   │       ├── cancers.ts
│   │       ├── class-groups.ts
│   │       ├── could-mean.ts
│   │       ├── dataset-tissues.ts
│   │       ├── edit-distance.ts
│   │       ├── filter-values.ts
│   │       ├── fold.ts
│   │       ├── gene-index.ts
│   │       ├── gene-resolver.ts
│   │       ├── gene-table.ts
│   │       ├── label-text.ts
│   │       ├── name-aliases.ts
│   │       ├── name-resolver.ts
│   │       ├── one-gene.ts
│   │       ├── page-readers.ts
│   │       ├── picture-names.ts
│   │       ├── places.ts
│   │       ├── query-clauses.ts
│   │       ├── release-id.ts
│   │       ├── release-in-use.ts
│   │       ├── release.ts
│   │       ├── snapshot-builder.ts
│   │       ├── snapshot-names.ts
│   │       ├── snapshot-sources.ts
│   │       ├── snapshot-store.ts
│   │       ├── snapshot.ts
│   │       ├── sources.ts
│   │       ├── stand-ins.ts
│   │       ├── types.ts
│   │       └── value-columns.ts
│   ├── utils/
│   │   ├── given.ts
│   │   └── word-lists.ts
│   └── index.ts
├── tests/
│   ├── config/
│   │   └── server-config.test.ts
│   ├── fixtures/
│   │   ├── data-files/
│   │   │   ├── blood_pea_disease_de.json
│   │   │   ├── cancer_cptac.tsv
│   │   │   ├── cancer_data.tsv
│   │   │   ├── interaction_consensus.tsv
│   │   │   ├── rna_cell_line_tcga_comparison.tsv
│   │   │   ├── rna_cell_lines.tsv
│   │   │   ├── rna_tissue_fantom.tsv
│   │   │   ├── rna_tissue_gtex.tsv
│   │   │   └── rna_tissue_hpa.tsv
│   │   ├── pages/
│   │   │   ├── not-found.html.txt
│   │   │   └── unknown-gene.txt
│   │   ├── pictures/
│   │   │   ├── cell-yellow-medium.jpg
│   │   │   └── multiplex-crop.jpg
│   │   ├── records/
│   │   │   ├── EGFR.xml
│   │   │   ├── OR4F5.xml
│   │   │   ├── SLC30A8.xml
│   │   │   └── TP53.xml
│   │   ├── more-cells.json
│   │   ├── plasma-rows.json
│   │   ├── search-rows.json
│   │   └── snapshot.json
│   ├── fuzz/
│   │   └── tools.fuzz.test.ts
│   ├── helpers/
│   │   ├── atlas-rows.ts
│   │   ├── bundled-snapshot.ts
│   │   ├── cancer-rows.ts
│   │   ├── clock.ts
│   │   ├── data-files.ts
│   │   ├── fake-atlas.ts
│   │   ├── fixtures.ts
│   │   ├── plasma-rows.ts
│   │   ├── release-pages.ts
│   │   ├── request-scope.ts
│   │   ├── surfaces.ts
│   │   ├── tool-bench.ts
│   │   └── zip.ts
│   ├── integration/
│   │   └── server.int.test.ts
│   ├── scripts/
│   │   └── build-snapshot.test.ts
│   ├── services/
│   │   ├── atlas/
│   │   │   ├── column-values.test.ts
│   │   │   ├── gene-record.test.ts
│   │   │   ├── http-client.test.ts
│   │   │   ├── picture-selection.test.ts
│   │   │   ├── pictures.test.ts
│   │   │   ├── response-cache.test.ts
│   │   │   └── search-api.test.ts
│   │   ├── cancer/
│   │   │   ├── evidence-plan.test.ts
│   │   │   └── gene-evidence.test.ts
│   │   ├── cell-lines/
│   │   │   ├── group-resolver.test.ts
│   │   │   └── tcga-studies.test.ts
│   │   ├── expression/
│   │   │   └── ranking.test.ts
│   │   ├── gene-search/
│   │   │   ├── find-genes.test.ts
│   │   │   └── text-search.test.ts
│   │   ├── index/
│   │   │   ├── archive-loader.test.ts
│   │   │   ├── disease-reader.test.ts
│   │   │   ├── index-file.test.ts
│   │   │   ├── index-folder.test.ts
│   │   │   ├── index-queries.test.ts
│   │   │   ├── index-store.test.ts
│   │   │   ├── load-failure.test.ts
│   │   │   └── zip-reader.test.ts
│   │   ├── plasma/
│   │   │   ├── disease-name.test.ts
│   │   │   └── explain-answer.test.ts
│   │   └── vocabulary/
│   │       ├── advanced-query.test.ts
│   │       ├── fold.test.ts
│   │       ├── gene-resolver.test.ts
│   │       ├── names.test.ts
│   │       ├── page-readers.test.ts
│   │       ├── query-clauses.test.ts
│   │       ├── release.test.ts
│   │       ├── snapshot-builder.test.ts
│   │       ├── snapshot-store.test.ts
│   │       └── tables.test.ts
│   ├── shared/
│   │   ├── credits.test.ts
│   │   ├── gene-classes.test.ts
│   │   ├── gene-tables.test.ts
│   │   ├── limits.test.ts
│   │   ├── render.test.ts
│   │   ├── schemas.test.ts
│   │   └── settle-parts.test.ts
│   ├── skills/
│   │   └── human-protein-atlas-guide.test.ts
│   ├── smoke/
│   │   └── definitions.smoke.test.ts
│   └── tools/
│       ├── find-cell-lines.test.ts
│       ├── get-cancer-evidence.test.ts
│       ├── get-expression.test.ts
│       ├── get-gene.test.ts
│       ├── get-images.test.ts
│       ├── list-reference.test.ts
│       ├── search-disease-proteins.test.ts
│       └── search-genes.test.ts
├── .dockerignore
├── .env.example
├── .gitattributes
├── .gitignore
├── .mcpbignore
├── AGENTS.md
├── biome.json
├── bun.lock
├── bunfig.toml
├── CHANGELOG.md
├── CLAUDE.md
├── devcheck.config.json
├── Dockerfile
├── LICENSE
├── manifest.json
├── mcp.json
├── package.json
├── plugin.json
├── README.md
├── server.json
├── tsconfig.build.json
├── tsconfig.json
├── tsconfig.scripts.json
└── vitest.config.ts
```

_Note: This tree excludes files and directories matched by .gitignore and default patterns._
