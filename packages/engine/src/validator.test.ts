import { describe, expect, it } from "vitest";

import { validateExecutionPlan } from "./validator";
import type { ExecutionPlan } from "./types";

function createManifest(
  kind = "package",
  id = "core",
  dependencies: Array<{ kind: string; id: string }> = [],
) {
  return {
    schemaVersion: 1,
    kind,
    id,
    name: id,
    version: "1.0.0",
    description: `Componente ${id}`,
    dependencies,
    packageDependencies: {},
    devPackageDependencies: {},
  };
}

function createPlan(
  overrides: Record<string, unknown> = {},
): ExecutionPlan {
  return {
    planVersion: 1,
    project: {
      name: "meu-projeto",
      scope: "@meu-projeto",
      root: "/tmp/meu-projeto",
      packageManager: "pnpm",
    },
    selectedComponents: [
      { kind: "package", id: "core" },
    ],
    resolvedComponents: [
      createManifest(),
    ],
    operations: [],
    ...overrides,
  } as ExecutionPlan;
}

function createInstallOperation(
  dependencies: Record<string, string> = {},
  devDependencies: Record<string, string> = {},
) {
  return {
    type: "install-dependencies",
    packageManager: "pnpm",
    dependencies,
    devDependencies,
  };
}

describe("Engine Plan Validator", () => {
  it("accepts a valid execution plan", () => {
    const result = validateExecutionPlan(createPlan());

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it("rejects a non-object plan", () => {
    const result = validateExecutionPlan(null);

    expect(result.valid).toBe(false);
    expect(result.errors[0].code).toBe("INVALID_PLAN");
  });

  it("rejects an unsupported plan version", () => {
    const result = validateExecutionPlan(
      createPlan({ planVersion: 2 }),
    );

    expect(result.valid).toBe(false);
    expect(result.errors[0].code).toBe("INVALID_PLAN_VERSION");
  });

  it("rejects invalid project metadata", () => {
    const result = validateExecutionPlan(
      createPlan({
        project: {
          name: "",
          scope: "invalid-scope",
          root: "/tmp/project",
          packageManager: "pnpm",
        },
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some((issue) => issue.code === "INVALID_PROJECT"),
    ).toBe(true);
  });

  it("rejects an invalid package manager", () => {
    const result = validateExecutionPlan(
      createPlan({
        project: {
          name: "meu-projeto",
          scope: "@meu-projeto",
          root: "/tmp/meu-projeto",
          packageManager: "invalid",
        },
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "INVALID_PACKAGE_MANAGER",
      ),
    ).toBe(true);
  });

  it("rejects a selected component that was not resolved", () => {
    const result = validateExecutionPlan(
      createPlan({
        resolvedComponents: [],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "MISSING_SELECTED_COMPONENT",
      ),
    ).toBe(true);
  });

  it("rejects duplicate selected components", () => {
    const result = validateExecutionPlan(
      createPlan({
        selectedComponents: [
          { kind: "package", id: "core" },
          { kind: "package", id: "core" },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "DUPLICATE_SELECTED_COMPONENT",
      ),
    ).toBe(true);
  });

  it("rejects duplicate resolved components", () => {
    const result = validateExecutionPlan(
      createPlan({
        resolvedComponents: [
          createManifest(),
          createManifest(),
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "DUPLICATE_RESOLVED_COMPONENT",
      ),
    ).toBe(true);
  });

  it("rejects an unresolved component dependency", () => {
    const result = validateExecutionPlan(
      createPlan({
        resolvedComponents: [
          createManifest("recipe", "drizzle", [
            { kind: "package", id: "core" },
            { kind: "package", id: "missing" },
          ]),
          createManifest(),
        ],
        selectedComponents: [
          { kind: "recipe", id: "drizzle" },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "MISSING_COMPONENT_DEPENDENCY",
      ),
    ).toBe(true);
  });

  it("rejects an unrelated resolved component", () => {
    const result = validateExecutionPlan(
      createPlan({
        resolvedComponents: [
          createManifest(),
          createManifest("package", "unrelated"),
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "UNREFERENCED_RESOLVED_COMPONENT",
      ),
    ).toBe(true);
  });

  it("accepts a valid dependency chain", () => {
    const result = validateExecutionPlan(
      createPlan({
        selectedComponents: [
          { kind: "recipe", id: "drizzle" },
        ],
        resolvedComponents: [
          createManifest("recipe", "drizzle", [
            { kind: "package", id: "core" },
          ]),
          createManifest(),
        ],
      }),
    );

    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("rejects unsafe file paths", () => {
    const result = validateExecutionPlan(
      createPlan({
        operations: [
          {
            type: "write-file",
            path: "../outside.txt",
            content: "unsafe",
          },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "UNSAFE_FILE_PATH",
      ),
    ).toBe(true);
  });

  it("rejects duplicate normalized file paths", () => {
    const result = validateExecutionPlan(
      createPlan({
        operations: [
          {
            type: "write-file",
            path: "src/index.ts",
            content: "first",
          },
          {
            type: "write-file",
            path: "src/./index.ts",
            content: "second",
          },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "DUPLICATE_FILE_OPERATION",
      ),
    ).toBe(true);
  });

  it("rejects invalid package names", () => {
    const result = validateExecutionPlan(
      createPlan({
        operations: [
          createInstallOperation({
            "Invalid Package": "^1.0.0",
          }),
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "INVALID_PACKAGE_NAME",
      ),
    ).toBe(true);
  });

  it("rejects empty dependency versions", () => {
    const result = validateExecutionPlan(
      createPlan({
        operations: [
          createInstallOperation({
            react: " ",
          }),
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "INVALID_PACKAGE_VERSION",
      ),
    ).toBe(true);
  });

  it("rejects a package manager mismatch", () => {
    const result = validateExecutionPlan(
      createPlan({
        operations: [
          {
            ...createInstallOperation({ react: "^19.0.0" }),
            packageManager: "npm",
          },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "INVALID_PACKAGE_MANAGER",
      ),
    ).toBe(true);
  });

  it("rejects multiple install operations", () => {
    const result = validateExecutionPlan(
      createPlan({
        operations: [
          createInstallOperation({ react: "^19.0.0" }),
          createInstallOperation({}, { typescript: "^5.9.0" }),
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "DUPLICATE_INSTALL_OPERATION",
      ),
    ).toBe(true);
  });

  it("warns when a package appears in both dependency groups with the same version", () => {
    const result = validateExecutionPlan(
      createPlan({
        operations: [
          createInstallOperation(
            { typescript: "^5.9.0" },
            { typescript: "^5.9.0" },
          ),
        ],
      }),
    );

    expect(result.valid).toBe(true);
    expect(
      result.warnings.some(
        (issue) => issue.code === "DEPENDENCY_GROUP_COLLISION",
      ),
    ).toBe(true);
  });

  it("rejects different versions across dependency groups", () => {
    const result = validateExecutionPlan(
      createPlan({
        operations: [
          createInstallOperation(
            { typescript: "^5.9.0" },
            { typescript: "^4.0.0" },
          ),
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "DEPENDENCY_GROUP_COLLISION",
      ),
    ).toBe(true);
  });

  it("warns about an empty install operation", () => {
    const result = validateExecutionPlan(
      createPlan({
        operations: [
          createInstallOperation(),
        ],
      }),
    );

    expect(result.valid).toBe(true);
    expect(
      result.warnings.some(
        (issue) => issue.code === "EMPTY_INSTALL_OPERATION",
      ),
    ).toBe(true);
  });

  it("rejects unknown operation types", () => {
    const result = validateExecutionPlan(
      createPlan({
        operations: [
          { type: "delete-project" },
        ],
      }),
    );

    expect(result.valid).toBe(false);
    expect(
      result.errors.some(
        (issue) => issue.code === "INVALID_OPERATION",
      ),
    ).toBe(true);
  });
});
