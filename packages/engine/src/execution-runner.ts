import {
  createExecutionJournal,
  transitionExecutionJournal,
  type ExecutionJournal,
} from "./execution-journal";
import {
  executePlanOperation,
  executeCommand,
  OperationExecutionError,
  type CommandExecutor,
  type OperationExecutionResult,
} from "./operation-executor";
import { saveExecutionJournal } from "./journal-store";
import { acquireProjectExecutionLock } from "./project-lock";
import { preflightExecutionPlan } from "./preflight";
import type { ExecutionPlan } from "./types";

interface CompletedOperation {
  index: number;
  result: OperationExecutionResult;
}

type PreflightResult = Awaited<ReturnType<typeof preflightExecutionPlan>>;
type JournalSaver = typeof saveExecutionJournal;

export interface ExecutionRunnerOptions {
  commandExecutor?: CommandExecutor;
  saveJournal?: JournalSaver;
}

export type ExecutionRunResult =
  | {
      status: "lock-failed";
      preflight: null;
      journal: null;
      error: string;
    }
  | {
      status: "blocked";
      preflight: PreflightResult;
      journal: null;
    }
  | {
      status: "completed";
      preflight: PreflightResult;
      journal: ExecutionJournal;
    }
  | {
      status: "rolled-back" | "rollback-failed";
      preflight: PreflightResult;
      journal: ExecutionJournal;
      error: string;
    }
  | {
      status: "recovery-required";
      preflight: PreflightResult;
      journal: ExecutionJournal;
      error: string;
      persistenceError: string;
    };

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getProjectRoot(input: unknown): string | null {
  if (!isRecord(input) || !isRecord(input.project)) {
    return null;
  }

  const root = input.project.root;

  if (typeof root !== "string" || root.trim().length === 0) {
    return null;
  }

  return root;
}

function getExecutionOrder(plan: ExecutionPlan): number[] {
  return plan.operations
    .map((operation, index) => ({ operation, index }))
    .sort((a, b) => {
      const priority = (type: string): number =>
        type === "install-dependencies" ? 1 : 0;

      return (
        priority(a.operation.type) - priority(b.operation.type) ||
        a.index - b.index
      );
    })
    .map(({ index }) => index);
}

async function executeLockedPlan(
  input: unknown,
  options: ExecutionRunnerOptions,
): Promise<ExecutionRunResult> {
  const preflight = await preflightExecutionPlan(input);

  if (!preflight.ready) {
    return { status: "blocked", preflight, journal: null };
  }

  const plan = input as ExecutionPlan;
  const commandExecutor = options.commandExecutor ?? executeCommand;
  const saveJournal = options.saveJournal ?? saveExecutionJournal;

  let journal = createExecutionJournal(plan);

  // Antes de qualquer efeito externo, falhas iniciais continuam sendo fatais.
  await saveJournal(journal);

  journal = transitionExecutionJournal(journal, { type: "start" });
  await saveJournal(journal);

  const completed: CompletedOperation[] = [];
  const persistenceErrors: string[] = [];

  let executionError: string | null = null;
  let failedIndex: number | null = null;

  const persist = async (): Promise<boolean> => {
    try {
      await saveJournal(journal);
      return true;
    } catch (error) {
      persistenceErrors.push(getErrorMessage(error));
      return false;
    }
  };

  const markRecoveryRequired = async (
    reason: string,
  ): Promise<ExecutionRunResult> => {
    if (journal.status !== "recovery-required") {
      journal = transitionExecutionJournal(journal, {
        type: "recovery-required",
        reason,
      });
    }

    const saved = await persist();

    return {
      status: "recovery-required",
      preflight,
      journal,
      error: reason,
      persistenceError: saved
        ? persistenceErrors.join("; ")
        : [
            ...persistenceErrors,
            "Não foi possível persistir o estado recovery-required.",
          ].join("; "),
    };
  };

  for (const index of getExecutionOrder(plan)) {
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index,
    });

    if (!(await persist())) {
      return markRecoveryRequired(
        "A persistência falhou antes da execução da operação. É necessária uma inspeção do journal.",
      );
    }

    let result: OperationExecutionResult;

    try {
      result = await executePlanOperation(
        plan.project.root,
        plan.operations[index]!,
        commandExecutor,
      );
    } catch (error) {
      executionError = getErrorMessage(error);
      failedIndex = index;

      journal = transitionExecutionJournal(journal, {
        type: "operation-failed",
        index,
        error: executionError,
        receipt:
          error instanceof OperationExecutionError ? error.receipt : undefined,
      });

      // Mesmo se a gravação falhar, o rollback ainda precisa acontecer.
      await persist();
      break;
    }

    completed.push({ index, result });

    journal = transitionExecutionJournal(journal, {
      type: "operation-succeeded",
      index,
      receipt: result.receipt,
    });

    if (!(await persist())) {
      executionError =
        "A operação foi executada, mas seu resultado não pôde ser persistido.";

      journal = transitionExecutionJournal(journal, {
        type: "execution-failed",
        error: executionError,
      });

      break;
    }
  }

  if (executionError === null) {
    journal = transitionExecutionJournal(journal, { type: "completed" });

    if (await persist()) {
      return { status: "completed", preflight, journal };
    }

    executionError =
      "As operações terminaram, mas não foi possível persistir o estado final.";

    journal = transitionExecutionJournal(journal, {
      type: "execution-failed",
      error: executionError,
    });
  }

  journal = transitionExecutionJournal(journal, {
    type: "rollback-started",
  });

  // A falha ao registrar o início do rollback não pode impedir as compensações.
  await persist();

  if (failedIndex !== null) {
    journal = transitionExecutionJournal(journal, {
      type: "operation-rollback-failed",
      index: failedIndex,
      error:
        "Não foi possível comprovar a reversão dos possíveis efeitos parciais da operação.",
    });

    await persist();
  }

  for (const item of completed.reverse()) {
    if (!item.result.rollback) {
      // Uma escrita que não criou arquivo não exige compensação.
      if (
        item.result.receipt.kind === "file-write" &&
        !item.result.receipt.created
      ) {
        journal = transitionExecutionJournal(journal, {
          type: "operation-rolled-back",
          index: item.index,
        });
      } else {
        // Instalações e operações sem compensação não são consideradas revertidas.
        journal = transitionExecutionJournal(journal, {
          type: "operation-rollback-failed",
          index: item.index,
          error:
            "A operação não possui uma compensação automática comprovadamente segura.",
        });
      }

      await persist();
      continue;
    }

    try {
      await item.result.rollback();

      journal = transitionExecutionJournal(journal, {
        type: "operation-rolled-back",
        index: item.index,
      });
    } catch (error) {
      journal = transitionExecutionJournal(journal, {
        type: "operation-rollback-failed",
        index: item.index,
        error: getErrorMessage(error),
      });
    }

    // Uma falha de persistência aqui não interrompe as próximas compensações.
    await persist();
  }

  journal = transitionExecutionJournal(journal, {
    type: "rollback-completed",
  });

  await persist();

  if (persistenceErrors.length > 0) {
    return markRecoveryRequired(
      "O rollback foi tentado, mas houve falha ao persistir um ou mais estados do journal.",
    );
  }

  const finalStatus = journal.status;

  if (finalStatus !== "rolled-back" && finalStatus !== "rollback-failed") {
    throw new Error(`Estado inesperado após rollback: ${finalStatus}`);
  }

  return {
    status: finalStatus,
    preflight,
    journal,
    error: executionError,
  };
}

export async function runExecutionPlan(
  input: unknown,
  options: ExecutionRunnerOptions = {},
): Promise<ExecutionRunResult> {
  const projectRoot = getProjectRoot(input);

  if (projectRoot === null) {
    const preflight = await preflightExecutionPlan(input);

    return { status: "blocked", preflight, journal: null };
  }

  let lock;

  try {
    lock = await acquireProjectExecutionLock(projectRoot);
  } catch (error) {
    return {
      status: "lock-failed",
      preflight: null,
      journal: null,
      error: getErrorMessage(error),
    };
  }

  let result: ExecutionRunResult | undefined;
  let executionFailure: unknown;

  try {
    result = await executeLockedPlan(input, options);
  } catch (error) {
    executionFailure = error;
  }

  let releaseFailure: unknown;

  try {
    await lock.release();
  } catch (error) {
    releaseFailure = error;
  }

  if (executionFailure !== undefined && releaseFailure !== undefined) {
    throw new AggregateError(
      [executionFailure, releaseFailure],
      "A execução falhou e também houve uma falha ao liberar o lock.",
    );
  }

  if (executionFailure !== undefined) {
    throw executionFailure;
  }

  if (releaseFailure !== undefined) {
    throw new Error(
      "A execução terminou, mas não foi possível liberar o lock do projeto.",
      { cause: releaseFailure },
    );
  }

  if (result === undefined) {
    throw new Error("A execução terminou sem produzir um resultado.");
  }

  return result;
}
