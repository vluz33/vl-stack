# Phase 2 — Project Generator

## Objective

Provide a project-generation API that connects the catalog and Planner to the transactional execution flow already implemented in the Engine, without duplicating execution mechanisms.

## Public API

### `prepareProject(input)`

- Receives `EngineInput` (project root, validated configuration, and Registry).
- Creates an `ExecutionPlan` using the Planner.
- Returns the plan and a quantitative summary.
- Does not create directories, files, journals, or execute package managers.
- Can be used for previews, reviews, and approval in the CLI.

### `generateProject(input, options?)`

- Prepares the plan through the same `prepareProject` function.
- Passes the plan to `runExecutionPlan`.
- Returns the plan, summary, and transactional execution result.
- Keeps preflight, conflict detection, locking, journaling, rollback, and recovery under the responsibility of the existing modules.
- The call represents the explicit authorization boundary for executing operations.

## Returned Summary

| Field                | Meaning                                            |
| -------------------- | -------------------------------------------------- |
| `selectedComponents` | Number of references selected in the configuration |
| `resolvedComponents` | Number of manifests after dependency resolution    |
| `files`              | Number of `write-file` operations                  |
| `dependencies`       | Consolidated production dependencies               |
| `devDependencies`    | Consolidated development dependencies              |

## Security and Limitations

- The generator does not implement a second file-writing or rollback mechanism.
- `prepareProject` has no side effects.
- `generateProject` does not bypass the Runner's preflight checks or locking.
- Arbitrary scripts from manifests are not executed.
- Templates continue to use only the tokens documented in Phase 1.
- Interactive confirmation and terminal previews are part of Phase 6 (CLI Create).

## Tests

`project-generator.test.ts` verifies that preparation does not write files and that generation forwards the plan to the Runner and creates the expected file through the transactional execution flow.
