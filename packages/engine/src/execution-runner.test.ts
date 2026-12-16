import { afterEach, describe, expect, it } from "vitest";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { ExecutionPlan } from "./types";
import type { CommandExecutor } from "./operation-executor";
import { loadExecutionJournal } from "./journal-store";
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
});
