# Catalog Templates

## Objective

Phase 1 introduces declarative descriptions of the files provided by each catalog component.

The manifest remains the composition unit: applications, packages, recipes, and presets can declare dependencies and an optional `files` list.

## Manifest Format

    {
      "schemaVersion": 1,
      "kind": "application",
      "id": "web",
      "name": "Web",
      "version": "1.0.0",
      "description": "Web application",
      "files": [
        {
          "path": "apps/web/README.md",
          "content": "# {{project.name}}\n\n{{project.description}}"
        }
      ]
    }

The `files` property is optional and defaults to `[]` when omitted, preserving compatibility with previous manifests.

Each entry contains only `path` and `content`.

## Supported Variables

Rendering is intentionally restricted. It does not execute JavaScript, functions, filters, or expressions.

| Token                        | Value                                                      |
| ---------------------------- | ---------------------------------------------------------- |
| `{{project.name}}`           | Project name                                               |
| `{{project.scope}}`          | Project package scope                                      |
| `{{project.description}}`    | Project description or an empty string                     |
| `{{project.packageManager}}` | Selected package manager (`pnpm`, `npm`, `yarn`, or `bun`) |

Unknown tokens and unresolved expressions cause plan creation to fail with an explicit error.

Values are replaced as literal text.

## Security and Determinism

- Paths must be relative to the project root.
- Absolute paths, Windows paths, `.`, `..`, and empty path segments are rejected.
- Two components cannot declare the same path within a single plan, even if their contents are identical.
- File ordering follows component resolution order and the order declared in each manifest.
- The Planner only transforms templates into `write-file` operations. File writing, preflight, journal, locking, and rollback remain the responsibility of the existing Engine.
- Dependency installation remains part of the execution plan and is added after file-writing operations.

## Phase Limitations

This phase establishes the template contract and operation generation.

It does not yet introduce complete templates for TanStack Start, Expo, Elysia, or shared packages.

These templates will be introduced in subsequent phases using this contract, together with their own READMEs and tests.
