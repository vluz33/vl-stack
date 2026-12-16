import { afterEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createExecutionJournal,
  transitionExecutionJournal,
} from "./execution-journal";
import { loadExecutionJournal, saveExecutionJournal } from "./journal-store";
import type { ExecutionPlan } from "./types";

const temporaryDirectories: string[] = [];

async function createProject(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "vl-stack-journal-v2-"));
  temporaryDirectories.push(root);
  return root;
}

function createPlan(root: string): ExecutionPlan {
  return {
    planVersion: 1,
    project: {
      name: "journal-v2-test",
      scope: "@test",
      root,
      packageManager: "pnpm",
    },
    selectedComponents: [],
    resolvedComponents: [],
    operations: [
      {
        type: "write-file",
        path: "src/index.ts",
        content: "export {};",
      },
    ],
  };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("Execution Journal Store v2", () => {
  it("persiste e recupera o recibo de uma operação", async () => {
    const root = await createProject();
    let journal = createExecutionJournal(createPlan(root));

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 0,
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-succeeded",
      index: 0,
      receipt: {
        kind: "file-write",
        path: "src/index.ts",
        created: true,
        contentHash: "c".repeat(64),
        createdDirectories: ["src"],
      },
    });

    await saveExecutionJournal(journal);

    const loaded = await loadExecutionJournal(root, journal.id);

    expect(loaded?.operations[0].receipt).toEqual(
      journal.operations[0].receipt,
    );
  });

  it("persiste o motivo de recuperação pendente", async () => {
    const root = await createProject();
    let journal = createExecutionJournal(createPlan(root));

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "recovery-required",
      reason: "Interrupção inesperada.",
    });

    await saveExecutionJournal(journal);

    const loaded = await loadExecutionJournal(root, journal.id);

    expect(loaded?.status).toBe("recovery-required");
    expect(loaded?.recoveryReason).toBe("Interrupção inesperada.");
  });

  it("rejeita diários da versão 1", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));
    const directory = join(root, ".vl-stack", "executions");

    await mkdir(directory, { recursive: true });

    const legacyJournal = {
      ...journal,
      journalVersion: 1,
    };

    await writeFile(
      join(directory, `${journal.id}.json`),
      JSON.stringify(legacyJournal),
    );

    await expect(loadExecutionJournal(root, journal.id)).rejects.toThrow(
      /Versão do Execution Journal não suportada/,
    );
  });

  it("rejeita recibo de escrita com hash inválido", async () => {
    const root = await createProject();
    let journal = createExecutionJournal(createPlan(root));

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 0,
    });

    journal = transitionExecutionJournal(journal, {
      type: "operation-succeeded",
      index: 0,
      receipt: {
        kind: "file-write",
        path: "src/index.ts",
        created: true,
        contentHash: "hash-inválido",
        createdDirectories: ["src"],
      },
    });

    await expect(saveExecutionJournal(journal)).rejects.toThrow(
      /Recibo de escrita inválido/,
    );
  });

  it("rejeita recibo de instalação com reversibilidade incorreta", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    const invalidJournal = {
      ...journal,
      operations: [
        {
          ...journal.operations[0],
          receipt: {
            kind: "install-dependencies",
            commandsCompleted: 1,
            reversible: true,
          },
        },
      ],
    };

    await expect(
      saveExecutionJournal(invalidJournal as typeof journal),
    ).rejects.toThrow(/Recibo de instalação inválido/);
  });

  it("rejeita diário recovery-required sem motivo", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    const invalidJournal = {
      ...journal,
      status: "recovery-required",
    };

    await expect(
      saveExecutionJournal(invalidJournal as typeof journal),
    ).rejects.toThrow(/precisa informar o motivo/);
  });

  it("mantém o conteúdo persistido como JSON válido", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    await saveExecutionJournal(journal);

    const content = await readFile(
      join(root, ".vl-stack", "executions", `${journal.id}.json`),
      "utf8",
    );

    expect(() => JSON.parse(content)).not.toThrow();
  });
});
