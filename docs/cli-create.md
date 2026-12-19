# CLI Create

The VL-stack CLI provides commands to inspect the tool and create new projects using components available in the catalog.

## Requirements

- Node.js 22 or a version compatible with the target configured in the CLI package.
- pnpm installed.
- Monorepo dependencies installed with `pnpm install`.
- VL-stack catalog available in the repository.

## Commands

### vl info

Displays basic information about the CLI and VL-stack project.

Example:

    vl info

### vl create

Creates a new project using a catalog preset.

    vl create <name> [options]

Arguments:

| Argument | Description                    |
| -------- | ------------------------------ |
| name     | Name of the project directory. |

Options:

| Option                      | Description                                           |
| --------------------------- | ----------------------------------------------------- |
| -d, --description <text>    | Project description.                                  |
| -s, --scope <scope>         | Monorepo package scope.                               |
| -p, --preset <preset>       | Catalog preset.                                       |
| --dir <path>                | Destination directory.                                |
| --package-manager <manager> | Package manager.                                      |
| --dry-run                   | Prepares and displays the plan without writing files. |
| -y, --yes                   | Skips interactive confirmation when applicable.       |

Basic example:

    vl create my-platform

Complete example:

    vl create my-platform \
      --description "Fullstack platform" \
      --scope @my-platform \
      --preset fullstack \
      --dir ./projects/my-platform \
      --package-manager pnpm

Dry-run:

    vl create my-platform \
      --preset fullstack \
      --dir ./projects/my-platform \
      --dry-run

Dry-run resolves components and prepares the execution plan, but must not create the destination directory or write files.

## Creation Workflow

1. Reads the provided arguments and options.
2. Validates metadata using the schemas from `@vl-stack/contracts`.
3. Loads the component catalog.
4. Resolves the selected preset and its related components.
5. Calls `prepareProject` to build the plan and display a summary.
6. If dry-run is enabled, exits after displaying the plan.
7. Otherwise, calls `generateProject`, which executes the plan through the Execution Runner.
8. After successful execution, initializes a Git repository in the generated directory using `git init`.

The CLI must not duplicate the Engine's planning or execution rules.

Component resolution and plan generation belong to the Engine. The CLI is responsible for the command-line interface, input validation, and presentation of results.

## Safety and Consistency

Project generation uses the transactional workflow already implemented in the Engine.

This keeps preflight checks, conflict detection, locking, journaling, rollback, and recovery mechanisms under the responsibility of the Execution Runner.

Before creating a project:

- Confirm the destination directory.
- Verify that the selected preset is correct.
- Review the components and files that will be added.
- Avoid running the command over a directory containing important files without making a backup first.

Git initialization occurs only after generation returns a successful completion status.

If generation fails, the CLI must not report the project as successfully created.

## Package Scope

The scope is used to name workspace packages.

The current schema accepts an identifier beginning with `@`, followed by lowercase letters, numbers, dots, underscores, or hyphens.

Valid example:

    --scope @my-platform

The `@company/project` format is not accepted by the current schema.

Use a single scope identifier.

## Testing and Validation

Run the following commands from the monorepo root:

    pnpm install
    pnpm --filter @vl-stack/cli test
    pnpm --filter @vl-stack/cli typecheck
    pnpm --filter @vl-stack/cli build

To run the test suite across all workspaces:

    pnpm test

If the root test script forwards arguments directly to workspaces, prefer the filtered command to run only CLI tests.

## Troubleshooting

### Catalog Not Found

Verify that the command is being executed inside a complete repository checkout and that the `catalog/` directory exists at the root.

### Unknown Component or Preset

Check the manifests available under `catalog/`.

The identifier passed to `--preset` must match a registered preset.

### Destination Directory Already Contains Files

Do not overwrite important files without reviewing the conflict.

Choose another directory or make a backup before trying again.

### git init Was Not Executed

Verify that Git is installed and available in the system PATH.

Repository initialization takes place after generation has completed successfully.

## Limitations

- The CLI depends on the local VL-stack catalog.
- Available components are limited to the manifests present in the catalog.
- Dry-run prepares and displays the plan; it does not validate the final installation of project dependencies.
- The CLI does not replace testing and validation of the generated project.
