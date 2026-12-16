import { randomUUID } from "node:crypto";
import type { ExecutionPlan, PlanOperation } from "./types";

export type JournalStatus =
  | "pending"
  | "running"
  | "failed"
  | "rolling-back"
  | "completed"
  | "rolled-back"
  | "rollback-failed"
  | "recovery-required";

export type JournalOperationStatus =
  | "pending"
  | "running"
  | "succeeded"
  | "failed"
  | "rolled-back"
  | "rollback-failed"
  | "skipped";

export interface FileWriteReceipt {
  kind: "file-write";
  path: string;
  created: boolean;
  contentHash: string;
  createdDirectories: string[];
}

export interface InstallDependenciesReceipt {
  kind: "install-dependencies";
  commandsCompleted: number;
  reversible: false;
}

export type OperationReceipt = FileWriteReceipt | InstallDependenciesReceipt;

export interface JournalOperation {
  id: string;
  index: number;
  operation: PlanOperation;
  status: JournalOperationStatus;
  receipt?: OperationReceipt;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  rollbackError?: string;
}

export interface ExecutionJournal {
  journalVersion: 2;
  id: string;
  projectRoot: string;
  status: JournalStatus;
  recoveryReason?: string;
  executionError?: string;
  createdAt: string;
  updatedAt: string;
  operations: JournalOperation[];
}

export type JournalEvent =
  | { type: "start" }
  | { type: "operation-started"; index: number }
  | {
      type: "operation-succeeded";
      index: number;
      receipt?: OperationReceipt;
    }
  | {
      type: "operation-failed";
      index: number;
      error: string;
      receipt?: OperationReceipt;
    }
  | { type: "operation-skipped"; index: number }
  | { type: "rollback-started" }
  | { type: "operation-rolled-back"; index: number }
  | {
      type: "operation-rollback-failed";
      index: number;
      error: string;
    }
  | { type: "execution-failed"; error: string }
  | { type: "completed" }
  | { type: "rollback-completed" }
  | { type: "recovery-required"; reason: string };

export function createExecutionJournal(
  plan: ExecutionPlan,
  now: Date = new Date(),
): ExecutionJournal {
  const timestamp = now.toISOString();

  return {
    journalVersion: 2,
    id: randomUUID(),
    projectRoot: plan.project.root,
    status: "pending",
    createdAt: timestamp,
    updatedAt: timestamp,
    operations: plan.operations.map((operation, index) => ({
      id: `operation-${String(index + 1).padStart(4, "0")}`,
      index,
      operation,
      status: "pending",
    })),
  };
}

function getOperation(
  journal: ExecutionJournal,
  index: number,
): JournalOperation {
  const operation = journal.operations[index];

  if (!operation || operation.index !== index) {
    throw new Error(`Operação inexistente no diário: índice ${index}.`);
  }

  return operation;
}

function assertStatus(actual: string, expected: string, action: string): void {
  if (actual !== expected) {
    throw new Error(
      `Transição inválida para ${action}: estado atual "${actual}", esperado "${expected}".`,
    );
  }
}

export function transitionExecutionJournal(
  journal: ExecutionJournal,
  event: JournalEvent,
  now: Date = new Date(),
): ExecutionJournal {
  const timestamp = now.toISOString();

  const next: ExecutionJournal = {
    ...journal,
    operations: journal.operations.map((operation) => ({
      ...operation,
      receipt: operation.receipt
        ? {
            ...operation.receipt,
            ...(operation.receipt.kind === "file-write"
              ? {
                  createdDirectories: [...operation.receipt.createdDirectories],
                }
              : {}),
          }
        : undefined,
    })),
    updatedAt: timestamp,
  };

  switch (event.type) {
    case "start": {
      assertStatus(next.status, "pending", event.type);
      next.status = "running";
      break;
    }

    case "operation-started": {
      assertStatus(next.status, "running", event.type);
      const operation = getOperation(next, event.index);
      assertStatus(operation.status, "pending", event.type);
      operation.status = "running";
      operation.startedAt = timestamp;
      break;
    }

    case "operation-succeeded": {
      assertStatus(next.status, "running", event.type);
      const operation = getOperation(next, event.index);
      assertStatus(operation.status, "running", event.type);
      operation.status = "succeeded";
      if (event.receipt !== undefined) {
        operation.receipt = event.receipt;
      }
      operation.finishedAt = timestamp;
      break;
    }

    case "operation-failed": {
      assertStatus(next.status, "running", event.type);
      const operation = getOperation(next, event.index);
      assertStatus(operation.status, "running", event.type);
      operation.status = "failed";
      operation.error = event.error;
      if (event.receipt !== undefined) {
        operation.receipt = event.receipt;
      }
      operation.finishedAt = timestamp;
      next.status = "failed";
      break;
    }

    case "operation-skipped": {
      assertStatus(next.status, "running", event.type);
      const operation = getOperation(next, event.index);
      assertStatus(operation.status, "pending", event.type);
      operation.status = "skipped";
      operation.finishedAt = timestamp;
      break;
    }

    case "rollback-started": {
      assertStatus(next.status, "failed", event.type);
      next.status = "rolling-back";

      for (const operation of next.operations) {
        if (operation.status === "pending") {
          operation.status = "skipped";
          operation.finishedAt = timestamp;
        }
      }

      break;
    }

    case "operation-rolled-back": {
      assertStatus(next.status, "rolling-back", event.type);
      const operation = getOperation(next, event.index);

      if (operation.status !== "succeeded" && operation.status !== "failed") {
        throw new Error(
          `Não é possível reverter uma operação no estado "${operation.status}".`,
        );
      }

      operation.status = "rolled-back";
      operation.finishedAt = timestamp;
      break;
    }

    case "operation-rollback-failed": {
      assertStatus(next.status, "rolling-back", event.type);
      const operation = getOperation(next, event.index);

      if (operation.status !== "succeeded" && operation.status !== "failed") {
        throw new Error(
          `Não é possível registrar falha de rollback para uma operação no estado "${operation.status}".`,
        );
      }

      operation.status = "rollback-failed";
      operation.rollbackError = event.error;
      operation.finishedAt = timestamp;
      break;
    }

    case "execution-failed": {
      if (next.status !== "running" && next.status !== "completed") {
        throw new Error(
          `Não é possível interromper a execução a partir do estado "${next.status}".`,
        );
      }

      if (event.error.trim().length === 0) {
        throw new Error("O motivo da falha da execução não pode ser vazio.");
      }

      next.status = "failed";
      next.executionError = event.error;
      break;
    }

    case "completed": {
      assertStatus(next.status, "running", event.type);

      const unfinished = next.operations.filter(
        (operation) =>
          operation.status !== "succeeded" && operation.status !== "skipped",
      );

      if (unfinished.length > 0) {
        throw new Error(
          "Não é possível concluir uma execução com operações pendentes ou incompletas.",
        );
      }

      next.status = "completed";
      break;
    }

    case "rollback-completed": {
      assertStatus(next.status, "rolling-back", event.type);

      const unfinished = next.operations.filter(
        (operation) =>
          operation.status === "succeeded" ||
          operation.status === "failed" ||
          operation.status === "running" ||
          operation.status === "pending",
      );

      if (unfinished.length > 0) {
        throw new Error(
          "Não é possível finalizar o rollback enquanto houver operações não tratadas.",
        );
      }

      next.status = next.operations.some(
        (operation) => operation.status === "rollback-failed",
      )
        ? "rollback-failed"
        : "rolled-back";
      break;
    }

    case "recovery-required": {
      if (next.status === "recovery-required") {
        throw new Error("O diário já está marcado como exigindo recuperação.");
      }

      if (event.reason.trim().length === 0) {
        throw new Error("O motivo da recuperação pendente não pode ser vazio.");
      }

      next.status = "recovery-required";
      next.recoveryReason = event.reason;
      break;
    }
  }

  return next;
}
