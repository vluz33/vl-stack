import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { readProjectSnapshot } from "./project-snapshot";
import type { ExecutionPlan } from "./types";

const temporaryDirectories: string[] = [];

async function createProject(): Promise<string> {
  const root = await mkdtemp(
    path.join(os.tmpdir(), "vl-stack-snapshot-"),
  );

  temporaryDirectories.push(root);

  return root;
}

function createPlan(
  operations: ExecutionPlan["operations"],
): ExecutionPlan {
  return {
    planVersion: 1,
    project: {
      name: "test-project",
      scope: "@test",
      root: "/tmp/test-project",
      packageManager: "pnpm",
    },
    selectedComponents: [],
    resolvedComponents: [],
    operations,
  };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );

  temporaryDirectories.length = 0;
});

describe("readProjectSnapshot", () => {
  it("reads dependencies from package.json", async () => {
    const root = await createProject();

    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({
        name: "test-project",
        dependencies: {
          react: "^19.0.0",
        },
        devDependencies: {
          typescript: "^5.9.0",
        },
      }),
    );

    const snapshot = await readProjectSnapshot(
      root,
      createPlan([]),
    );

    expect(snapshot.dependencies).toEqual({
      react: "^19.0.0",
    });

    expect(snapshot.devDependencies).toEqual({
      typescript: "^5.9.0",
    });
  });

  it("reads only files referenced by write-file operations", async () => {
    const root = await createProject();

    await mkdir(path.join(root, "src"), {
      recursive: true,
    });

    await writeFile(
      path.join(root, "src", "index.ts"),
      "export const value = 1;",
    );

    await writeFile(
      path.join(root, "unrelated.txt"),
      "Não deve ser carregado.",
    );

    const plan = createPlan([
      {
        type: "write-file",
        path: "src/index.ts",
        content: "export const value = 2;",
      },
    ]);

    const snapshot = await readProjectSnapshot(root, plan);

    expect(snapshot.files).toEqual({
      "src/index.ts": "export const value = 1;",
    });
  });

  it("ignores files that do not exist yet", async () => {
    const root = await createProject();

    const snapshot = await readProjectSnapshot(
      root,
      createPlan([
        {
          type: "write-file",
          path: "src/new-file.ts",
          content: "export {};",
        },
      ]),
    );

    expect(snapshot.files).toEqual({});
  });

  it("supports a new project without package.json", async () => {
    const root = await createProject();

    const snapshot = await readProjectSnapshot(
      root,
      createPlan([]),
    );

    expect(snapshot.dependencies).toEqual({});
    expect(snapshot.devDependencies).toEqual({});
    expect(snapshot.files).toEqual({});
  });

  it("rejects invalid package.json", async () => {
    const root = await createProject();

    await writeFile(
      path.join(root, "package.json"),
      "{ invalid json",
    );

    await expect(
      readProjectSnapshot(root, createPlan([])),
    ).rejects.toThrow("JSON inválido");
  });

  it("rejects directory traversal", async () => {
    const root = await createProject();

    await expect(
      readProjectSnapshot(
        root,
        createPlan([
          {
            type: "write-file",
            path: "../outside.txt",
            content: "unsafe",
          },
        ]),
      ),
    ).rejects.toThrow("Caminho inseguro");
  });

  it("rejects symbolic links", async () => {
    const root = await createProject();
    const outside = await createProject();

    await writeFile(
      path.join(outside, "secret.txt"),
      "conteúdo externo",
    );

    await symlink(
      path.join(outside, "secret.txt"),
      path.join(root, "secret.txt"),
    );

    await expect(
      readProjectSnapshot(
        root,
        createPlan([
          {
            type: "write-file",
            path: "secret.txt",
            content: "novo conteúdo",
          },
        ]),
      ),
    ).rejects.toThrow("Link simbólico não permitido");
  });

  it("rejects package.json symbolic links", async () => {
    const root = await createProject();
    const outside = await createProject();

    await writeFile(
      path.join(outside, "package.json"),
      JSON.stringify({
        dependencies: {
          malicious: "*",
        },
      }),
    );

    await symlink(
      path.join(outside, "package.json"),
      path.join(root, "package.json"),
    );

    await expect(
      readProjectSnapshot(root, createPlan([])),
    ).rejects.toThrow("Link simbólico não permitido");
  });
});
