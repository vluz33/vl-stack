# VL Stack

**A modular TypeScript toolkit for composing, generating, and validating application architectures.**

VL Stack is an extensible project-scaffolding platform. It is being designed to let developers compose projects from independently selectable applications, shared packages, technology integrations, and presets. Its central responsibility is not simply copying templates: it resolves component dependencies, builds an execution plan, validates that plan against the destination project, previews the intended changes, and executes them with an auditable journal and rollback strategy.

> **Development status:** early development. The contracts, configuration loader, catalog registry, planner, conflict detection, project snapshot reader, plan validator, preflight checks, execution journal, journal store, and file writer are implemented. The Execution Runner is the next planned component. Dependency installation and end-to-end project generation are not yet complete.

## Vision and goals

The objective is to make robust TypeScript project foundations repeatable without forcing every project into one rigid template.

A project should be assembled from only the capabilities it needs: web, mobile, administration, backend, shared domain packages, database, authentication, UI systems, and optional features.

Primary goals:

1. **Composable architecture:** independently select applications, packages, recipes, and presets.
2. **Consistency:** establish predictable conventions and compatible technology combinations.
3. **Plan before mutation:** resolve and validate the complete set of changes before executing them.
4. **Safety:** identify file and dependency conflicts; never silently overwrite user code.
5. **Recoverability:** persist execution progress and roll back completed operations when possible.
6. **Extensibility:** add catalog components and generators without redesigning the engine.
7. **Project independence:** generated projects must work without VL Stack installed.
8. **Version stability:** catalog updates must not silently modify previously generated projects.

## Design principles

- **Modular monolith:** a single repository with clear package boundaries; no premature microservices.
- **Separation of concerns:** CLI, config, contracts, registry, planner, validator, and executor have distinct responsibilities.
- **Declarative configuration:** project choices can be expressed in `vl.config.ts`; interactive prompts will be another input path.
- **Explicit execution plan:** every planned mutation is represented as an operation before execution.
- **Fail visibly:** errors should identify the affected component, dependency, path, or operation.
- **Non-destructive defaults:** conflicting files are reported, not overwritten.
- **Testable core:** engine behavior should be testable without a real CLI session or network.
- **Portable foundations:** minimize platform-specific assumptions and native binaries.

## Core concepts

| Concept     | Responsibility                                     | Example                                         |
| ----------- | -------------------------------------------------- | ----------------------------------------------- |
| Application | Executable application in the generated project    | TanStack Start web, Expo mobile, Elysia backend |
| Package     | Reusable library shared by applications            | Core, contracts, database access                |
| Recipe      | Technology integration or implementation choice    | Drizzle, PostgreSQL, Better Auth                |
| Preset      | Composition of applications, packages, and recipes | Fullstack starter                               |
| Generator   | Produces a code artifact in an existing project    | CRUD resource, endpoint, auth module            |

These categories are intentionally distinct. A technology such as PostgreSQL is not itself an application; a recipe describes an integration, while a package is a reusable unit in the resulting monorepo.

## Technology direction

The initial target ecosystem is TypeScript and Node.js, managed as a pnpm monorepo.

| Area               | Preferred technology                           |
| ------------------ | ---------------------------------------------- |
| Runtime / language | Node.js 22+, TypeScript                        |
| Package manager    | pnpm (contracts also recognize npm, yarn, bun) |
| Web                | TanStack Start + React                         |
| Mobile             | Expo + React Native                            |
| Backend            | Elysia                                         |
| Database           | PostgreSQL                                     |
| ORM                | Drizzle                                        |
| Authentication     | Better Auth                                    |
| Schemas/contracts  | Zod                                            |
| Server state       | TanStack Query                                 |
| Web UI             | shadcn/ui                                      |
| Mobile UI          | react-native-reusables                         |
| CLI                | Commander; interactive prompts planned         |
| Config loading     | jiti                                           |
| Tests              | Vitest                                         |
| Lint/format        | ESLint + Prettier                              |

This is the preferred stack direction, not a claim that every integration is implemented or mandatory. The catalog should support alternative combinations as it grows.

## Repository structure

The current known top-level structure is:

```text
vl-stack/
├── packages/
│   ├── cli/
│   │   └── src/
│   │       └── index.ts
│   ├── config/
│   │   └── src/
│   ├── contracts/
│   │   └── src/
│   ├── engine/
│   │   └── src/
│   └── registry/
│       └── src/
├── catalog/
│   ├── applications/
│   │   └── tanstack-start/
│   ├── packages/
│   │   └── core/
│   ├── recipes/
│   │   └── drizzle/
│   └── presets/
│       └── fullstack/
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── eslint.config.mjs
├── .prettierrc.json
├── .prettierignore
├── .gitignore
└── vl.config.example.ts
```

The tree shows the known current structure and representative catalog entries; package directories contain their own manifests, source files, tests, and TypeScript configuration.

### Workspace packages

- **`packages/cli`** — command-line entry point. Currently a minimal Commander application with an `info` command. It will collect user intent and present engine results, not duplicate engine business rules.
- **`packages/contracts`** — shared Zod schemas and types: project metadata/configuration, component kinds/references, and component manifests.
- **`packages/config`** — `defineConfig`, `validateConfig`, and `loadConfig`; loads TypeScript configuration through `jiti` and validates it against contracts.
- **`packages/registry`** — discovers catalog directories, reads and validates `manifest.json`, checks references, resolves components, and detects dependency cycles.
- **`packages/engine`** — planner, dependency merging, conflict detection, project snapshot, plan validation, preflight, execution journal, journal persistence, file writer, and rollback primitives.

### Catalog

The catalog is kept separate from engine orchestration. Current representative entries:

- `catalog/applications/tanstack-start`
- `catalog/packages/core`
- `catalog/recipes/drizzle`
- `catalog/presets/fullstack`

Each component is described by a `manifest.json`. The registry validates the manifest and dependency graph. The current catalog is intentionally small and is not yet a complete stack.

## Current implementation status

| Area                    | Status                 | Details                                                                |
| ----------------------- | ---------------------- | ---------------------------------------------------------------------- |
| pnpm workspace          | Implemented            | Workspace packages recognized by pnpm                                  |
| CLI                     | Minimal implementation | Commander entry point and `info`                                       |
| Contracts               | Implemented            | Zod schemas and tests                                                  |
| Config                  | Implemented            | Declarative TS config loading and validation                           |
| Registry                | Implemented            | Discovery, manifest validation, resolution, cycle detection            |
| Planner                 | Implemented            | Component expansion, deduplication, dependency merging                 |
| Conflict detector       | Implemented            | File and dependency conflicts                                          |
| Project snapshot        | Implemented            | Reads package metadata and planned paths; checks unsafe paths/symlinks |
| Plan validator          | Implemented            | Structural and semantic plan validation                                |
| Preflight               | Implemented            | Combines validation, snapshot, and conflict checks                     |
| Execution journal       | Implemented            | Operation states and rollback lifecycle transitions                    |
| Journal store           | Implemented            | Validated JSON persistence, temp file, fsync and rename                |
| File writer             | Implemented            | Exclusive no-overwrite creation, content hash, guarded rollback        |
| Execution Runner        | Next                   | Coordinates operations, journal, and rollback                          |
| Dependency installation | Pending                | Package-manager process adapters                                       |
| Interactive creation    | Pending                | Prompts and complete CLI workflow                                      |
| Full catalog            | Pending                | Real combinations of apps, packages, recipes, presets                  |
| Generators              | Planned                | Artifact generation in existing projects                               |
| Doctor / diagnostics    | Planned                | Project consistency and drift checks                                   |

### Latest reported quality baseline

At the latest reported checkpoint, formatting check, ESLint, TypeScript checks, and tests passed. The test count was **84 total**: 3 contracts, 5 registry, and 76 engine tests. The File Writer has 8 focused tests covering file creation, identical existing content, conflicting content, rollback, preservation of modified files, traversal rejection, symlink-directory rejection, and preservation of directories containing unrelated files.

This is the latest reported baseline, not a guarantee about future changes.

## How the architecture works

```text
User intent
   |
CLI / config loader
   |
Validated project configuration
   |
Catalog registry and dependency resolution
   |
Execution planner
   |
ExecutionPlan
   |
Plan validator + project snapshot
   |
Preflight conflict detection
   |
Preview and approval
   |
Execution Runner
   |-- journal updates
   |-- file operations
   |-- dependency installation
   |-- rollback on failure
   |
Generated independent project
```

### Planning

The planner reads selected applications, packages, recipes, and presets. It resolves component references, expands dependencies, deduplicates components, merges package dependencies, and reports incompatible version requirements. Its output is an `ExecutionPlan`, not an immediate filesystem mutation.

### Validation and preflight

The plan validator checks the plan version, project metadata, component references, dependency relationships, operation shapes, file paths, duplicate operations, package names and versions, and package-manager values.

Preflight reads a snapshot of the destination project and compares planned operations with the current state. Conflicts should be visible before execution begins.

### Execution journal

The journal records execution and operation lifecycle states, including pending, running, failed, rolling back, completed, rolled back, and rollback failed. The journal store persists validated journal data under `.vl-stack/executions` in the target project.

### File writer

The current writer supports planned file writes. It validates relative paths, rejects traversal and absolute paths, checks the root and parent directories for symlinks or invalid directory types, refuses to overwrite different existing content, treats identical content as unchanged, creates files with exclusive `wx` mode, and records a SHA-256 hash plus created directories.

Rollback removes only files whose current contents still match the recorded hash, and does not remove directories containing unrelated files.

**Important limitation:** exclusive `wx` creation prevents replacing an existing destination, but the current direct write is not fully atomic content publication. A hard process termination during a write could leave a partial file. Filesystem path checks also cannot eliminate every race with another process concurrently changing directory entries.

## Configuration

A project is described declaratively in `vl.config.ts`. Simplified example:

```ts
import { defineConfig } from "@vl-stack/config";

export default defineConfig({
  project: {
    name: "my-project",
    scope: "@acme",
    description: "An example modular application",
  },
  packageManager: "pnpm",
  applications: ["tanstack-start", "expo", "manager", "backend"],
  packages: ["core", "contracts", "db", "auth", "ui-web", "ui-mobile"],
  recipes: ["postgres", "drizzle", "better-auth", "zod", "tanstack-query"],
  presets: [],
  technologies: {
    frontend: "react",
    backend: "elysia",
    database: "postgresql",
    orm: "drizzle",
    authentication: "better-auth",
  },
  features: {
    pwa: true,
    docker: true,
    testing: true,
  },
});
```

This illustrates the intended configuration model. Identifiers are only usable when the corresponding catalog entries exist. The current contract includes `schemaVersion`, project metadata, package manager, selected component identifiers, technology selections, and boolean features.

## Catalog manifest model

A manifest declares component identity and kind, semantic version, name, description, component dependencies, runtime package dependencies, development package dependencies, and (optionally) generated files.

Illustrative example (not a verbatim current catalog file):

```json
{
  "kind": "recipe",
  "id": "drizzle",
  "version": "0.1.0",
  "name": "Drizzle ORM",
  "description": "Database ORM integration",
  "dependencies": [{ "kind": "package", "id": "core" }],
  "packageDependencies": { "drizzle-orm": "^0.0.0" },
  "devPackageDependencies": {}
}
```

The actual schema in `packages/contracts` is authoritative. The optional `files` array contains relative `path` and text `content` entries. The Planner renders the supported project tokens and converts them to `write-file` operations; it does not write to disk directly. See [`docs/catalog-templates.md`](docs/catalog-templates.md) for the format, supported variables, and path-safety rules.

## Execution safety and recovery

Safety is a core product requirement:

- validate plans before execution;
- detect conflicts against the target project;
- refuse silent overwrites;
- persist an execution journal;
- make operation transitions explicit;
- roll back completed operations in reverse order;
- preserve files modified after creation;
- record rollback failures rather than hiding them.

The runner must distinguish an operation failure from a journal persistence failure and report incomplete recovery clearly.

## Development setup

Requirements: Node.js 22+ (intended baseline), pnpm 10.x, and Git.

```bash
git clone https://github.com/<your-account>/vl-stack.git
cd vl-stack
pnpm install

pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

Root scripts currently include:

| Script              | Purpose                                    |
| ------------------- | ------------------------------------------ |
| `pnpm dev`          | Run the configured development entry point |
| `pnpm build`        | Build workspace packages                   |
| `pnpm typecheck`    | TypeScript checks across packages          |
| `pnpm test`         | Run package tests                          |
| `pnpm lint`         | ESLint                                     |
| `pnpm format`       | Format files with Prettier                 |
| `pnpm format:check` | Verify formatting without writing changes  |

The root `package.json` is authoritative for exact script definitions.

## CLI commands: implemented and planned

| Command       | Intended responsibility                               | Status                    |
| ------------- | ----------------------------------------------------- | ------------------------- |
| `vl info`     | Display VL Stack information                          | Basic version implemented |
| `vl create`   | Create from prompts or config                         | Planned                   |
| `vl add`      | Add a component to an existing project                | Planned                   |
| `vl remove`   | Remove a component with dependency checks             | Planned                   |
| `vl generate` | Run a code generator                                  | Planned                   |
| `vl doctor`   | Diagnose configuration and project health             | Planned                   |
| `vl update`   | Explicitly update managed metadata/catalog references | Planned                   |
| `vl list`     | List catalog components                               | Planned                   |

## Roadmap

### Phase 1 — Foundation (implemented)

Workspace, contracts, config loader, catalog registry, manifest validation, dependency resolution and cycle detection.

**Exit criterion:** valid configurations and catalog entries resolve deterministically; invalid references fail with useful errors.

### Phase 2 — Planning and preflight (implemented)

Execution plan, dependency merge/conflict checks, project snapshot, plan validator, and preflight.

**Exit criterion:** the engine can explain intended changes and reject unsafe plans without mutating the project.

### Phase 3 — Execution infrastructure (in progress)

Journal, journal persistence, and File Writer are implemented. Next: Execution Runner, deterministic operation order, journal updates, reverse rollback, and structured results.

**Exit criterion:** file-operation plans execute with auditable state and controlled failure recovery.

### Phase 4 — Dependency installation

Define package-manager adapters; implement pnpm first; invoke processes with argument arrays rather than shell interpolation; capture output and exit codes; handle timeouts/cancellation; journal the install operation; define lockfile/package manifest recovery.

### Phase 5 — End-to-end project creation

Connect config, registry, planner, preflight, preview, and runner; add interactive prompts; support config-driven creation; create a minimal functional preset.

### Phase 6 — Catalog expansion

Add core applications and packages, database/ORM/auth/UI recipes, compatibility metadata, and composition tests.

### Phase 7 — Generators and maintenance

Add/remove components, generate artifacts, track managed files, detect drift, and implement `vl doctor` and explicit migration/update workflows.

### Phase 8 — Public release and ecosystem

Documentation, examples, catalog authoring guide, contribution guide, semantic versioning, release automation, compatibility matrix, security review, and multiplatform CI.

## Current limitations

- VL Stack is not yet a complete scaffolding product.
- The CLI is minimal.
- The catalog contains only representative entries.
- The catalog still contains only representative entries; complete application and shared-package templates are pending.
- Interactive prompts and end-to-end generation are pending.
- The example config may mention components not yet present in the catalog.
- Broader operating-system and filesystem testing is still required.

## Contributing

Contributions are welcome around architecture, contracts, registry behavior, tests, documentation, and catalog design.

Before submitting changes:

1. Preserve package boundaries and avoid duplicating engine rules in the CLI.
2. Add or update tests for behavior changes.
3. Run formatting, lint, typecheck, and tests.
4. Do not add destructive file behavior without explicit design and tests.
5. Update documentation when contracts, manifests, or CLI behavior change.

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
```

## License

A license has not yet been specified. Add a `LICENSE` file before publishing the repository as an open-source project or accepting external contributions. The selected license determines how others may use, modify, and redistribute the project.
