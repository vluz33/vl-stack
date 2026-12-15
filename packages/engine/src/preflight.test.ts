import { afterEach, describe, expect, it } from "vitest";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ExecutionPlan } from "./types";
import { preflightExecutionPlan } from "./preflight";

const temporaryDirectories: string[] = [];

async function createProjectDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "vl-stack-preflight-"));
  temporaryDirectories.push(directory);
  return directory;
}

function createPlan(
  root: string,
  operations: ExecutionPlan["operations"] = [],
): ExecutionPlan {
  return {
    planVersion: 1,
    project: {
      name: "test-project",
      scope: "@test",
      root,
      packageManager: "pnpm",
    },
    selectedComponents: [],
    resolvedComponents: [],
    operations,
  };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("preflightExecutionPlan", () => {
  it("autoriza um plano válido sem conflitos", async () => {
    const root = await createProjectDirectory();
    const plan = createPlan(root);

    const result = await preflightExecutionPlan(plan);

    expect(result.ready).toBe(true);
    expect(result.validation.valid).toBe(true);
    expect(result.conflicts).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.snapshot).toBeDefined();
  });

  it("interrompe o preflight quando o plano é inválido", async () => {
    const invalidPlan = {
      planVersion: 999,
      project: {},
      selectedComponents: [],
      resolvedComponents: [],
      operations: [],
    };

    const result = await preflightExecutionPlan(invalidPlan);

    expect(result.ready).toBe(false);
    expect(result.validation.valid).toBe(false);
    expect(result.validation.errors.length).toBeGreaterThan(0);
    expect(result.conflicts).toEqual([]);
    expect(result.snapshot).toBeUndefined();
  });

  it("bloqueia a execução quando um arquivo já existe com conteúdo diferente", async () => {
    const root = await createProjectDirectory();

    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "src/example.ts"), "export const oldValue = 1;");

    const plan = createPlan(root, [
      {
        type: "write-file",
        path: "src/example.ts",
        content: "export const newValue = 2;",
      },
    ]);

    const result = await preflightExecutionPlan(plan);

    expect(result.ready).toBe(false);
    expect(
      result.conflicts.some(
        (conflict) => conflict.code === "FILE_ALREADY_EXISTS",
      ),
    ).toBe(true);
  });

  it("permite reutilizar um arquivo quando o conteúdo é idêntico", async () => {
    const root = await createProjectDirectory();
    const content = "export const value = 1;";

    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "src/example.ts"), content);

    const plan = createPlan(root, [
      {
        type: "write-file",
        path: "src/example.ts",
        content,
      },
    ]);

    const result = await preflightExecutionPlan(plan);

    expect(result.ready).toBe(true);
    expect(result.conflicts).toEqual([]);
  });

  it("bloqueia dependências com versões incompatíveis", async () => {
    const root = await createProjectDirectory();

    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        name: "existing-project",
        dependencies: {
          zod: "^3.0.0",
        },
      }),
    );

    const plan = createPlan(root, [
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: {
          zod: "^4.1.0",
        },
        devDependencies: {},
      },
    ]);

    const result = await preflightExecutionPlan(plan);

    expect(result.ready).toBe(false);
    expect(
      result.conflicts.some(
        (conflict) =>
          conflict.code === "DEPENDENCY_VERSION_MISMATCH",
      ),
    ).toBe(true);
  });

  it("não bloqueia o plano por avisos não impeditivos", async () => {
    const root = await createProjectDirectory();

    const plan = createPlan(root, [
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: {
          zod: "^4.1.0",
        },
        devDependencies: {
          zod: "^4.1.0",
        },
      },
    ]);

    const result = await preflightExecutionPlan(plan);

    expect(result.ready).toBe(true);
    expect(result.validation.warnings.length).toBeGreaterThan(0);
    expect(result.validation.errors).toEqual([]);
  });

  it("retorna erro quando não consegue ler o package.json", async () => {
    const root = await createProjectDirectory();

    await writeFile(join(root, "package.json"), "{ json inválido");

    const plan = createPlan(root);

    const result = await preflightExecutionPlan(plan);

    expect(result.ready).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].code).toBe("SNAPSHOT_READ_FAILED");
    expect(result.snapshot).toBeUndefined();
  });

  it("não altera os arquivos existentes durante o preflight", async () => {
    const root = await createProjectDirectory();
    const originalContent = "export const original = true;";

    await mkdir(join(root, "src"), { recursive: true });
    await writeFile(join(root, "src/example.ts"), originalContent);

    const plan = createPlan(root, [
      {
        type: "write-file",
        path: "src/example.ts",
        content: "export const generated = true;",
      },
    ]);

    await preflightExecutionPlan(plan);

    const contentAfterPreflight = await readFile(
      join(root, "src/example.ts"),
      "utf8",
    );

    expect(contentAfterPreflight).toBe(originalContent);
  });
});
