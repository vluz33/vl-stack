import { describe, expect, it } from "vitest";
import type { ExecutionPlan } from "./types";
import {
  createExecutionJournal,
  transitionExecutionJournal,
} from "./execution-journal";

function createPlan(): ExecutionPlan {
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
    operations: [
      {
        type: "write-file",
        path: "src/index.ts",
        content: "export {};",
      },
      {
        type: "install-dependencies",
        packageManager: "pnpm",
        dependencies: {
          zod: "^4.1.0",
        },
        devDependencies: {},
      },
    ],
  };
}

describe("Execution Journal", () => {
  it("cria um diário com todas as operações pendentes", () => {
    const journal = createExecutionJournal(
      createPlan(),
      new Date("2026-12-15T12:00:00.000Z"),
    );

    expect(journal.journalVersion).toBe(2);
    expect(journal.id).toBeTruthy();
    expect(journal.status).toBe("pending");
    expect(journal.operations).toHaveLength(2);
    expect(journal.operations[0].id).toBe("operation-0001");
    expect(journal.operations[1].id).toBe("operation-0002");
    expect(
      journal.operations.every((operation) => operation.status === "pending"),
    ).toBe(true);
  });

  it("inicia uma execução", () => {
    const journal = createExecutionJournal(createPlan());

    const next = transitionExecutionJournal(journal, { type: "start" });

    expect(next.status).toBe("running");
    expect(journal.status).toBe("pending");
  });

  it("registra uma operação concluída", () => {
    let journal = createExecutionJournal(createPlan());

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 0,
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-succeeded",
      index: 0,
    });

    expect(journal.operations[0].status).toBe("succeeded");
    expect(journal.operations[0].startedAt).toBeTruthy();
    expect(journal.operations[0].finishedAt).toBeTruthy();
  });

  it("registra a falha de uma operação e interrompe a execução", () => {
    let journal = createExecutionJournal(createPlan());

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 0,
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-failed",
      index: 0,
      error: "Erro de escrita",
    });

    expect(journal.status).toBe("failed");
    expect(journal.operations[0].status).toBe("failed");
    expect(journal.operations[0].error).toBe("Erro de escrita");
  });

  it("permite concluir uma execução com todas as operações concluídas", () => {
    let journal = createExecutionJournal(createPlan());

    journal = transitionExecutionJournal(journal, { type: "start" });

    for (let index = 0; index < 2; index += 1) {
      journal = transitionExecutionJournal(journal, {
        type: "operation-started",
        index,
      });
      journal = transitionExecutionJournal(journal, {
        type: "operation-succeeded",
        index,
      });
    }

    journal = transitionExecutionJournal(journal, {
      type: "completed",
    });

    expect(journal.status).toBe("completed");
  });

  it("permite pular uma operação e concluir as demais", () => {
    let journal = createExecutionJournal(createPlan());

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "operation-skipped",
      index: 0,
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 1,
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-succeeded",
      index: 1,
    });
    journal = transitionExecutionJournal(journal, {
      type: "completed",
    });

    expect(journal.status).toBe("completed");
    expect(journal.operations[0].status).toBe("skipped");
  });

  it("registra rollback concluído", () => {
    let journal = createExecutionJournal(createPlan());

    journal = transitionExecutionJournal(journal, { type: "start" });

    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 0,
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-succeeded",
      index: 0,
    });

    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 1,
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-failed",
      index: 1,
      error: "Falha na instalação",
    });

    journal = transitionExecutionJournal(journal, {
      type: "rollback-started",
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-rolled-back",
      index: 0,
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-rolled-back",
      index: 1,
    });
    journal = transitionExecutionJournal(journal, {
      type: "rollback-completed",
    });

    expect(journal.status).toBe("rolled-back");
    expect(journal.operations[0].status).toBe("rolled-back");
    expect(journal.operations[1].status).toBe("rolled-back");
  });

  it("registra falha durante o rollback", () => {
    let journal = createExecutionJournal(createPlan());

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 0,
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-failed",
      index: 0,
      error: "Falha original",
    });
    journal = transitionExecutionJournal(journal, {
      type: "rollback-started",
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-rollback-failed",
      index: 0,
      error: "Falha ao reverter",
    });
    journal = transitionExecutionJournal(journal, {
      type: "rollback-completed",
    });

    expect(journal.status).toBe("rollback-failed");
    expect(journal.operations[0].status).toBe("rollback-failed");
    expect(journal.operations[0].rollbackError).toBe("Falha ao reverter");
  });

  it("rejeita transições fora da sequência permitida", () => {
    const journal = createExecutionJournal(createPlan());

    expect(() =>
      transitionExecutionJournal(journal, {
        type: "operation-started",
        index: 0,
      }),
    ).toThrow();

    expect(() =>
      transitionExecutionJournal(journal, {
        type: "completed",
      }),
    ).toThrow();
  });

  it("rejeita a conclusão com operações incompletas", () => {
    let journal = createExecutionJournal(createPlan());

    journal = transitionExecutionJournal(journal, { type: "start" });
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index: 0,
    });
    journal = transitionExecutionJournal(journal, {
      type: "operation-succeeded",
      index: 0,
    });

    expect(() =>
      transitionExecutionJournal(journal, {
        type: "completed",
      }),
    ).toThrow(/operações pendentes ou incompletas/);
  });
});
