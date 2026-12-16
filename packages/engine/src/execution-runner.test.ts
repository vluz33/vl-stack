import { afterEach, describe, expect, it } from "vitest";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ExecutionPlan } from "./types";
import type { CommandExecutor } from "./operation-executor";
import { JournalPersistenceError, loadExecutionJournal, saveExecutionJournal } from "./journal-store";
import { acquireProjectExecutionLock } from "./project-lock";
import { runExecutionPlan } from "./execution-runner";

const temporaryDirectories: string[] = [];

async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function createProjectDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "vl-stack-runner-"));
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
      name: "runner-test",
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
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("runExecutionPlan", () => {
  it("conclui um plano sem operações", async () => {
    const root = await createProjectDirectory();

    const result = await runExecutionPlan(createPlan(root));

    expect(result.status).toBe("completed");

    if (result.status !== "completed") {
      throw new Error("Era esperada uma execução concluída.");
    }

    expect(result.journal.status).toBe("completed");
    expect(result.journal.operations).toEqual([]);
  });

  it("cria arquivos e persiste o journal", async () => {
    const root = await createProjectDirectory();

    const plan = createPlan(root, [
      {
        type: "write-file",
        path: "src/generated.ts",
        content: "export const generated = true;\n",
      },
    ]);

    const result = await runExecutionPlan(plan);

    expect(result.status).toBe("completed");
    expect(await readFile(join(root, "src/generated.ts"), "utf8")).toBe(
      "export const generated = true;\n",
    );

    if (result.status !== "completed") {
      throw new Error("Era esperada uma execução concluída.");
    }

    const saved = await loadExecutionJournal(root, result.journal.id);

    expect(saved).not.toBeNull();
    expect(saved?.status).toBe("completed");
    expect(saved?.operations[0].status).toBe("succeeded");
  });

  it("bloqueia um plano com conflito sem criar journal", async () => {
    const root = await createProjectDirectory();

    const filePath = join(root, "existing.ts");
    const { writeFile } = await import("node:fs/promises");

    await writeFile(filePath, "original");

    const plan = createPlan(root, [
      {
        type: "write-file",
        path: "existing.ts",
        content: "different",
      },
    ]);

    const result = await runExecutionPlan(plan);

    expect(result.status).toBe("blocked");
    expect(result.journal).toBeNull();
    expect(await readFile(filePath, "utf8")).toBe("original");
  });

  it("executa escritas antes da instalação mesmo quando a instalação vem primeiro no plano", async () => {
    const root = await createProjectDirectory();

    const plan = createPlan(root, [
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: {
          zod: "^4.1.0",
        },
        devDependencies: {},
      },
      {
        type: "write-file",
        path: "src/before-install.ts",
        content: "export const ready = true;\n",
      },
    ]);

    let fileExistedWhenInstalling = false;

    const commandExecutor: CommandExecutor = async () => {
      fileExistedWhenInstalling = await pathExists(
        join(root, "src/before-install.ts"),
      );

      return { stdout: "", stderr: "" };
    };

    const result = await runExecutionPlan(plan, { commandExecutor });

    expect(result.status).toBe("completed");
    expect(fileExistedWhenInstalling).toBe(true);
  });

  it("reverte arquivos quando a instalação falha", async () => {
    const root = await createProjectDirectory();

    const plan = createPlan(root, [
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: {
          zod: "^4.1.0",
        },
        devDependencies: {},
      },
      {
        type: "write-file",
        path: "src/generated.ts",
        content: "export const generated = true;\n",
      },
    ]);

    const failingCommand: CommandExecutor = async () => {
      throw new Error("Falha simulada na instalação.");
    };

    const result = await runExecutionPlan(plan, {
      commandExecutor: failingCommand,
    });

    expect(result.status).toBe("rollback-failed");

    if (
      result.status === "blocked" ||
      result.status === "completed" ||
      result.status === "lock-failed"
    ) {
      throw new Error("Era esperada uma falha durante a execução.");
    }

    expect(result.journal.operations[0].status).toBe("rollback-failed");
    expect(result.journal.operations[1].status).toBe("rolled-back");
    expect(await pathExists(join(root, "src/generated.ts"))).toBe(false);

    const saved = await loadExecutionJournal(root, result.journal.id);

    expect(saved?.status).toBe("rollback-failed");
  });

  it("persiste recibo parcial quando um comando de instalação falha", async () => {
    const root = await createProjectDirectory();
    let commandCount = 0;

    const commandExecutor: CommandExecutor = async () => {
      commandCount += 1;

      if (commandCount === 2) {
        throw new Error("Falha simulada no segundo comando.");
      }

      return { stdout: "", stderr: "" };
    };

    const plan = createPlan(root, [
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: { zod: "^4.1.0" },
        devDependencies: { vitest: "^3.2.0" },
      },
    ]);

    const result = await runExecutionPlan(plan, { commandExecutor });

    expect(result.status).toBe("rollback-failed");

    if (result.status !== "rollback-failed") {
      throw new Error("Era esperada uma falha de rollback.");
    }

    expect(result.journal.operations[0]?.receipt).toEqual({
      kind: "install-dependencies",
      commandsCompleted: 1,
      reversible: false,
    });

    const saved = await loadExecutionJournal(root, result.journal.id);

    expect(saved?.operations[0]?.receipt).toEqual({
      kind: "install-dependencies",
      commandsCompleted: 1,
      reversible: false,
    });
  });

  it("bloqueia caminhos inseguros no preflight", async () => {
    const root = await createProjectDirectory();

    const plan = createPlan(root, [
      {
        type: "write-file",
        path: "../outside.ts",
        content: "unsafe",
      },
    ]);

    const result = await runExecutionPlan(plan);

    expect(result.status).toBe("blocked");
    expect(result.journal).toBeNull();
  });

  it("não executa comandos externos quando não há instalação", async () => {
    const root = await createProjectDirectory();
    let commandCount = 0;

    const commandExecutor: CommandExecutor = async () => {
      commandCount += 1;
      return { stdout: "", stderr: "" };
    };

    const result = await runExecutionPlan(createPlan(root), {
      commandExecutor,
    });

    expect(result.status).toBe("completed");
    expect(commandCount).toBe(0);
  });

  it("executa dependências de produção e desenvolvimento separadamente", async () => {
    const root = await createProjectDirectory();
    const calls: Array<{ command: string; args: string[] }> = [];

    const commandExecutor: CommandExecutor = async (command, args) => {
      calls.push({ command, args });
      return { stdout: "", stderr: "" };
    };

    const plan = createPlan(root, [
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: {
          zod: "^4.1.0",
        },
        devDependencies: {
          vitest: "^3.2.0",
        },
      },
    ]);

    const result = await runExecutionPlan(plan, { commandExecutor });

    expect(result.status).toBe("completed");
    expect(calls).toEqual([
      {
        command: "pnpm",
        args: ["add", "zod@^4.1.0"],
      },
      {
        command: "pnpm",
        args: ["add", "--save-dev", "vitest@^3.2.0"],
      },
    ]);
  });

  it("recusa uma segunda execução enquanto o projeto está bloqueado", async () => {
    const root = await createProjectDirectory();
    const lock = await acquireProjectExecutionLock(root);

    try {
      const result = await runExecutionPlan(createPlan(root));

      expect(result.status).toBe("lock-failed");

      if (result.status !== "lock-failed") {
        throw new Error("Era esperada uma falha de aquisição do lock.");
      }

      expect(result.error).toContain("bloqueado");
    } finally {
      await lock.release();
    }

    const newLock = await acquireProjectExecutionLock(root);
    await newLock.release();
  });

  it("libera o lock quando o preflight bloqueia o plano", async () => {
    const root = await createProjectDirectory();

    const plan = createPlan(root, [
      {
        type: "write-file",
        path: "../outside.ts",
        content: "unsafe",
      },
    ]);

    const result = await runExecutionPlan(plan);

    expect(result.status).toBe("blocked");

    const lock = await acquireProjectExecutionLock(root);
    await lock.release();
  });

  it("libera o lock após uma exceção inesperada durante a persistência", async () => {
    const root = await createProjectDirectory();

    await import("node:fs/promises").then(({ mkdir }) =>
      mkdir(join(root, ".vl-stack"), { recursive: true }),
    );

    // Impede a criação do diretório de diários.
    await writeFile(join(root, ".vl-stack", "executions"), "not-a-directory");

    await expect(runExecutionPlan(createPlan(root))).rejects.toThrow();

    // A aquisição seguinte comprova que o lock anterior foi liberado.
    const lock = await acquireProjectExecutionLock(root);
    await lock.release();
  });

  it("reverte uma escrita quando falha a persistência do sucesso da operação", async () => {
    const root = await createProjectDirectory();
    let saves = 0;

    const result = await runExecutionPlan(
      createPlan(root, [
        {
          type: "write-file",
          path: "src/generated.ts",
          content: "export const generated = true;\n",
        },
      ]),
      {
        saveJournal: async (journal) => {
          saves += 1;

          if (saves === 4) {
            throw new Error("Falha simulada ao persistir sucesso.");
          }

          await saveExecutionJournal(journal);
        },
      },
    );

    expect(result.status).toBe("recovery-required");
    expect(await pathExists(join(root, "src/generated.ts"))).toBe(false);

    if (result.status !== "recovery-required") {
      throw new Error("Era esperada recuperação obrigatória.");
    }

    const saved = await loadExecutionJournal(root, result.journal.id);
    expect(saved?.status).toBe("recovery-required");
    expect(saved?.operations[0]?.status).toBe("rolled-back");
  });

  it("continua o rollback quando falha a persistência do início da compensação", async () => {
    const root = await createProjectDirectory();
    let saves = 0;

    const result = await runExecutionPlan(
      createPlan(root, [
        {
          type: "write-file",
          path: "first.ts",
          content: "first",
        },
        {
          type: "write-file",
          path: "second.ts",
          content: "second",
        },
        {
          type: "install-dependencies",
          packageManager: "pnpm",
          dependencies: { zod: "^4.1.0" },
          devDependencies: {},
        },
      ]),
      {
        commandExecutor: async () => {
          throw new Error("Falha simulada na instalação.");
        },
        saveJournal: async (journal) => {
          saves += 1;

          if (saves === 9) {
            throw new Error("Falha simulada ao iniciar rollback.");
          }

          await saveExecutionJournal(journal);
        },
      },
    );

    expect(result.status).toBe("recovery-required");
    expect(await pathExists(join(root, "first.ts"))).toBe(false);
    expect(await pathExists(join(root, "second.ts"))).toBe(false);
  });

  it("continua as demais compensações quando falha a persistência de uma delas", async () => {
    const root = await createProjectDirectory();
    let saves = 0;

    const result = await runExecutionPlan(
      createPlan(root, [
        {
          type: "write-file",
          path: "first.ts",
          content: "first",
        },
        {
          type: "write-file",
          path: "second.ts",
          content: "second",
        },
        {
          type: "install-dependencies",
          packageManager: "pnpm",
          dependencies: { zod: "^4.1.0" },
          devDependencies: {},
        },
      ]),
      {
        commandExecutor: async () => {
          throw new Error("Falha simulada na instalação.");
        },
        saveJournal: async (journal) => {
          saves += 1;

          if (saves === 11) {
            throw new Error("Falha simulada ao persistir compensação.");
          }

          await saveExecutionJournal(journal);
        },
      },
    );

    expect(result.status).toBe("recovery-required");
    expect(await pathExists(join(root, "first.ts"))).toBe(false);
    expect(await pathExists(join(root, "second.ts"))).toBe(false);
  });

  it("reverte as operações quando falha a persistência da conclusão", async () => {
    const root = await createProjectDirectory();
    let saves = 0;

    const result = await runExecutionPlan(
      createPlan(root, [
        {
          type: "write-file",
          path: "generated.ts",
          content: "generated",
        },
      ]),
      {
        saveJournal: async (journal) => {
          saves += 1;

          if (saves === 5) {
            throw new Error("Falha simulada ao persistir conclusão.");
          }

          await saveExecutionJournal(journal);
        },
      },
    );

    expect(result.status).toBe("recovery-required");
    expect(await pathExists(join(root, "generated.ts"))).toBe(false);

    if (result.status !== "recovery-required") {
      throw new Error("Era esperada recuperação obrigatória.");
    }

    const saved = await loadExecutionJournal(root, result.journal.id);
    expect(saved?.status).toBe("recovery-required");
    expect(saved?.operations[0]?.status).toBe("rolled-back");
  });

  it("não executa uma operação quando seu journal foi publicado, mas a durabilidade não foi confirmada", async () => {
    const root = await createProjectDirectory();
    let saves = 0;
    let commandCount = 0;

    const result = await runExecutionPlan(
      createPlan(root, [
        {
          type: "install-dependencies",
          packageManager: "pnpm",
          dependencies: { zod: "^4.1.0" },
          devDependencies: {},
        },
      ]),
      {
        commandExecutor: async () => {
          commandCount += 1;
          return { stdout: "", stderr: "" };
        },
        saveJournal: async (journal) => {
          saves += 1;

          if (saves === 3) {
            throw new JournalPersistenceError(
              "Journal publicado, mas durabilidade não confirmada.",
              true,
              new Error("Falha simulada no fsync do diretório."),
            );
          }

          await saveExecutionJournal(journal);
        },
      },
    );

    expect(result.status).toBe("recovery-required");
    expect(commandCount).toBe(0);

    if (result.status !== "recovery-required") {
      throw new Error("Era esperada recuperação obrigatória.");
    }

    const saved = await loadExecutionJournal(root, result.journal.id);

    expect(saved?.status).toBe("recovery-required");
    expect(saved?.operations[0]?.status).toBe("running");
  });

  it("reverte uma operação quando o resultado foi publicado, mas a durabilidade não foi confirmada", async () => {
    const root = await createProjectDirectory();
    let saves = 0;

    const result = await runExecutionPlan(
      createPlan(root, [
        {
          type: "write-file",
          path: "generated.ts",
          content: "export const generated = true;\n",
        },
      ]),
      {
        saveJournal: async (journal) => {
          saves += 1;

          if (saves === 4) {
            throw new JournalPersistenceError(
              "Resultado publicado, mas durabilidade não confirmada.",
              true,
              new Error("Falha simulada no fsync do diretório."),
            );
          }

          await saveExecutionJournal(journal);
        },
      },
    );

    expect(result.status).toBe("recovery-required");
    expect(await pathExists(join(root, "generated.ts"))).toBe(false);

    if (result.status !== "recovery-required") {
      throw new Error("Era esperada recuperação obrigatória.");
    }

    const saved = await loadExecutionJournal(root, result.journal.id);

    expect(saved?.status).toBe("recovery-required");
    expect(saved?.operations[0]?.status).toBe("rolled-back");
  });
});
