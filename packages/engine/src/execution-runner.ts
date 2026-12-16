import {
  createExecutionJournal,
  transitionExecutionJournal,
  type ExecutionJournal,
} from "./execution-journal";
import {
  executePlanOperation,
  executeCommand,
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

export interface ExecutionRunnerOptions {
  commandExecutor?: CommandExecutor;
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
    return {
      status: "blocked",
      preflight,
      journal: null,
    };
  }

  const plan = input as ExecutionPlan;
  const commandExecutor = options.commandExecutor ?? executeCommand;

  let journal = createExecutionJournal(plan);

  await saveExecutionJournal(journal);

  journal = transitionExecutionJournal(journal, { type: "start" });
  await saveExecutionJournal(journal);

  const completed: CompletedOperation[] = [];
  let executionError: string | null = null;
  let failedIndex: number | null = null;

  for (const index of getExecutionOrder(plan)) {
    journal = transitionExecutionJournal(journal, {
      type: "operation-started",
      index,
    });
    await saveExecutionJournal(journal);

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
      });
      await saveExecutionJournal(journal);
      break;
    }

    completed.push({ index, result });

    journal = transitionExecutionJournal(journal, {
      type: "operation-succeeded",
      index,
    });
    await saveExecutionJournal(journal);
  }

  if (executionError === null) {
    journal = transitionExecutionJournal(journal, { type: "completed" });
    await saveExecutionJournal(journal);

    return {
      status: "completed",
      preflight,
      journal,
    };
  }

  journal = transitionExecutionJournal(journal, {
    type: "rollback-started",
  });
  await saveExecutionJournal(journal);

  // Uma operação que falhou pode ter produzido efeitos parciais.
  // Não declaramos sua reversão sem uma compensação comprovável.
  if (failedIndex !== null) {
    journal = transitionExecutionJournal(journal, {
      type: "operation-rollback-failed",
      index: failedIndex,
      error:
        "Não foi possível comprovar a reversão dos possíveis efeitos parciais da operação.",
    });
    await saveExecutionJournal(journal);
  }

  for (const item of completed.reverse()) {
    if (!item.result.rollback) {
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

    await saveExecutionJournal(journal);
  }

  journal = transitionExecutionJournal(journal, {
    type: "rollback-completed",
  });
  await saveExecutionJournal(journal);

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

  // Sem uma raiz utilizável, não há como adquirir o lock.
  // O preflight ainda pode explicar os erros de configuração.
  if (projectRoot === null) {
    const preflight = await preflightExecutionPlan(input);

    return {
      status: "blocked",
      preflight,
      journal: null,
    };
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

  // O lock permanece ativo durante o preflight, execução e rollback.
  // O finally tenta liberá-lo em qualquer caminho de saída.
  try {
    return await executeLockedPlan(input, options);
  } finally {
    await lock.release();
  }
}
