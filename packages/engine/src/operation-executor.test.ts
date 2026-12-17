import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import {
  executePlanOperation,
  OperationExecutionError,
  type CommandExecutor,
} from "./operation-executor";

const temporaryDirectories: string[] = [];

async function createProject(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "vl-stack-executor-"));
  temporaryDirectories.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("executePlanOperation", () => {
  it("devolve recibo de arquivo com hash e diretórios criados", async () => {
    const root = await createProject();

    const result = await executePlanOperation(root, {
      type: "write-file",
      path: "src/generated.ts",
      content: "export const value = 42;",
    });

    expect(result.reversible).toBe(true);
    expect(result.receipt).toMatchObject({
      kind: "file-write",
      path: "src/generated.ts",
      created: true,
      createdDirectories: ["src"],
    });

    await expect(
      readFile(join(root, "src/generated.ts"), "utf8"),
    ).resolves.toBe("export const value = 42;");
  });

  it("devolve recibo de instalação com todos os comandos concluídos", async () => {
    const root = await createProject();
    const calls: string[] = [];

    const commandExecutor: CommandExecutor = async (command) => {
      calls.push(command);
      return { stdout: "", stderr: "" };
    };

    const result = await executePlanOperation(
      root,
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: { zod: "^4.1.0" },
        devDependencies: { vitest: "^3.2.0" },
      },
      commandExecutor,
    );

    expect(calls).toEqual(["pnpm"]);
    expect(result.reversible).toBe(false);
    expect(result.receipt).toEqual({
      kind: "install-dependencies",
      commandsCompleted: 1,
      reversible: false,
    });
  });

  it("preserva recibo parcial quando um comando de instalação falha", async () => {
    const root = await createProject();
    let callCount = 0;

    const commandExecutor: CommandExecutor = async () => {
      callCount += 1;

      if (callCount === 2) {
        throw new Error("Falha simulada no segundo target.");
      }

      return { stdout: "", stderr: "" };
    };

    await expect(
      executePlanOperation(
        root,
        {
          type: "install-dependencies",
          packageManager: "pnpm",
          dependencies: { zod: "^4.1.0" },
          devDependencies: { vitest: "^3.2.0" },
          installTargets: ["first", "second"],
        },
        commandExecutor,
      ),
    ).rejects.toMatchObject({
      name: "OperationExecutionError",
      receipt: {
        kind: "install-dependencies",
        commandsCompleted: 1,
        reversible: false,
      },
    });
  });

  it("gera recibo com zero comandos quando não há dependências", async () => {
    const root = await createProject();

    const commandExecutor: CommandExecutor = async () => {
      throw new Error("Não deveria executar comandos.");
    };

    const result = await executePlanOperation(
      root,
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: {},
        devDependencies: {},
      },
      commandExecutor,
    );

    expect(result.receipt).toEqual({
      kind: "install-dependencies",
      commandsCompleted: 0,
      reversible: false,
    });
  });

  it("não considera reversível uma escrita que já existia", async () => {
    const root = await createProject();

    await executePlanOperation(root, {
      type: "write-file",
      path: "existing.ts",
      content: "same",
    });

    const result = await executePlanOperation(root, {
      type: "write-file",
      path: "existing.ts",
      content: "same",
    });

    expect(result.reversible).toBe(true);
    expect(result.receipt).toMatchObject({
      kind: "file-write",
      created: false,
    });
    expect(result.rollback).toBeUndefined();
  });

  it("preserva a causa original da falha de instalação", async () => {
    const root = await createProject();
    const originalError = new Error("Erro original.");

    const commandExecutor: CommandExecutor = async () => {
      throw originalError;
    };

    try {
      await executePlanOperation(
        root,
        {
          type: "install-dependencies",
          packageManager: "pnpm",
          dependencies: { zod: "^4.1.0" },
          devDependencies: {},
        },
        commandExecutor,
      );

      throw new Error("Era esperada uma falha.");
    } catch (error) {
      expect(error).toBeInstanceOf(OperationExecutionError);

      if (!(error instanceof OperationExecutionError)) {
        throw error;
      }

      expect(error.cause).toBe(originalError);
      expect(error.receipt).toEqual({
        kind: "install-dependencies",
        commandsCompleted: 0,
        reversible: false,
      });
    }
  });
});
