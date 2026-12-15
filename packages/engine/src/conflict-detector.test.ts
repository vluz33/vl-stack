import { describe, expect, it } from "vitest";
import { detectConflicts } from "./conflict-detector";
import type {
  ExecutionPlan,
  ProjectSnapshot,
} from "./types";

function createPlan(
  operations: ExecutionPlan["operations"],
): ExecutionPlan {
  return {
    planVersion: 1,
    project: {
      name: "meu-projeto",
      scope: "@meu-projeto",
      root: "/tmp/meu-projeto",
      packageManager: "pnpm",
    },
    selectedComponents: [],
    resolvedComponents: [],
    operations,
  };
}

function createSnapshot(
  overrides: Partial<ProjectSnapshot> = {},
): ProjectSnapshot {
  return {
    files: {},
    dependencies: {},
    devDependencies: {},
    ...overrides,
  };
}

describe("ConflictDetector", () => {
  it("deve detectar arquivo existente com conteúdo diferente", () => {
    const plan = createPlan([
      {
        type: "write-file",
        path: "src/index.ts",
        content: "export const value = 2;",
      },
    ]);

    const snapshot = createSnapshot({
      files: {
        "src/index.ts": "export const value = 1;",
      },
    });

    const conflicts = detectConflicts(plan, snapshot);

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      code: "FILE_ALREADY_EXISTS",
      severity: "error",
      target: "src/index.ts",
    });
  });

  it("não deve detectar conflito quando o conteúdo do arquivo é igual", () => {
    const content = "export const value = 1;";

    const plan = createPlan([
      {
        type: "write-file",
        path: "src/index.ts",
        content,
      },
    ]);

    const snapshot = createSnapshot({
      files: {
        "src/index.ts": content,
      },
    });

    expect(detectConflicts(plan, snapshot)).toEqual([]);
  });

  it("deve rejeitar caminhos absolutos", () => {
    const plan = createPlan([
      {
        type: "write-file",
        path: "/tmp/fora.ts",
        content: "conteúdo",
      },
    ]);

    const conflicts = detectConflicts(plan, createSnapshot());

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].code).toBe("UNSAFE_FILE_PATH");
  });

  it("deve rejeitar tentativas de sair da raiz do projeto", () => {
    const plan = createPlan([
      {
        type: "write-file",
        path: "../../fora.ts",
        content: "conteúdo",
      },
    ]);

    const conflicts = detectConflicts(plan, createSnapshot());

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].code).toBe("UNSAFE_FILE_PATH");
  });

  it("deve detectar versão incompatível de dependência existente", () => {
    const plan = createPlan([
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: {
          zod: "^4.1.0",
        },
        devDependencies: {},
      },
    ]);

    const snapshot = createSnapshot({
      dependencies: {
        zod: "^3.0.0",
      },
    });

    const conflicts = detectConflicts(plan, snapshot);

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      code: "DEPENDENCY_VERSION_MISMATCH",
      target: "zod",
      existing: "^3.0.0",
      proposed: "^4.1.0",
    });
  });

  it("não deve detectar conflito quando as versões coincidem", () => {
    const plan = createPlan([
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: {
          zod: "^4.1.0",
        },
        devDependencies: {},
      },
    ]);

    const snapshot = createSnapshot({
      dependencies: {
        zod: "^4.1.0",
      },
    });

    expect(detectConflicts(plan, snapshot)).toEqual([]);
  });

  it("deve permitir caminhos relativos normalizáveis", () => {
    const plan = createPlan([
      {
        type: "write-file",
        path: "./src//index.ts",
        content: "export const value = 1;",
      },
    ]);

    const conflicts = detectConflicts(plan, createSnapshot());

    expect(conflicts).toEqual([]);
  });
});
