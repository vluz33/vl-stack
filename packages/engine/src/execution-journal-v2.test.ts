import { describe, expect, it } from "vitest";
import {
  createExecutionJournal,
  transitionExecutionJournal,
} from "./execution-journal";
import type { ExecutionPlan } from "./types";

function createPlan(): ExecutionPlan {
  return {
    planVersion: 1,
    project: {
      name: "journal-v2-test",
      scope: "@test",
      root: "/tmp/journal-v2-test",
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

describe("Execution Journal v2", () => {
  it("cria diários na versão 2", () => {
    const journal = createExecutionJournal(createPlan());

    expect(journal.journalVersion).toBe(2);
  });

  it("registra recibo de escrita em uma operação concluída", () => {
    let journal = createExecutionJournal(createPlan());

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 0,
    });

    const receipt = {
      kind: "file-write" as const,
      path: "src/index.ts",
      created: true,
      contentHash: "a".repeat(64),
      createdDirectories: ["src"],
    };

    journal = transitionExecutionJournal(journal, {
      type: "operation-succeeded",
      index: 0,
      receipt,
    });

    expect(journal.operations[0].receipt).toEqual(receipt);
  });

  it("registra recibo de instalação sem reversão automática", () => {
    const plan = createPlan();
    plan.operations = [
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: { zod: "^4.1.0" },
        devDependencies: {},
      },
    ];

    let journal = createExecutionJournal(plan);

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 0,
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-succeeded",
      index: 0,
      receipt: {
        kind: "install-dependencies",
        commandsCompleted: 2,
        reversible: false,
      },
    });

    expect(journal.operations[0].receipt).toEqual({
      kind: "install-dependencies",
      commandsCompleted: 2,
      reversible: false,
    });
  });

  it("marca uma execução como exigindo recuperação", () => {
    let journal = createExecutionJournal(createPlan());

    journal = transitionExecutionJournal(journal, { type: "start" });

    journal = transitionExecutionJournal(journal, {
      type: "recovery-required",
      reason: "O processo foi interrompido durante uma operação.",
    });

    expect(journal.status).toBe("recovery-required");
    expect(journal.recoveryReason).toBe(
      "O processo foi interrompido durante uma operação.",
    );
  });

  it("não aceita motivo vazio para recuperação", () => {
    const journal = createExecutionJournal(createPlan());

    expect(() =>
      transitionExecutionJournal(journal, {
        type: "recovery-required",
        reason: "   ",
      }),
    ).toThrow(/motivo da recuperação pendente não pode ser vazio/);
  });

  it("permite exigir recuperação após uma execução concluída", () => {
    let journal = createExecutionJournal(createPlan());

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "operation-skipped",
      index: 0,
    });
    journal = transitionExecutionJournal(journal, {
      type: "completed",
    });

    journal = transitionExecutionJournal(journal, {
      type: "recovery-required",
      reason: "Falha ao persistir o estado final.",
    });

    expect(journal.status).toBe("recovery-required");
    expect(journal.recoveryReason).toBe("Falha ao persistir o estado final.");
  });

  it("não modifica o diário original ao registrar um recibo", () => {
    let journal = createExecutionJournal(createPlan());

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 0,
    });

    const original = journal;

    const updated = transitionExecutionJournal(journal, {
      type: "operation-succeeded",
      index: 0,
      receipt: {
        kind: "file-write",
        path: "src/index.ts",
        created: true,
        contentHash: "b".repeat(64),
        createdDirectories: ["src"],
      },
    });

    expect(original.operations[0].receipt).toBeUndefined();
    expect(updated.operations[0].receipt).toBeDefined();
  });
});
