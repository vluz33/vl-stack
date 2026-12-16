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
import { preflightExecutionPlan } from "./preflight";
import type { ExecutionPlan } from "./types";

interface CompletedOperation {
  index: number;
  result: OperationExecutionResult;
}

export interface ExecutionRunnerOptions {
  commandExecutor?: CommandExecutor;
}

export type ExecutionRunResult =
  | {
      status: "blocked";
      preflight: Awaited<ReturnType<typeof preflightExecutionPlan>>;
      journal: null;
    }
  | {
      status: "completed";
      preflight: Awaited<ReturnType<typeof preflightExecutionPlan>>;
      journal: ExecutionJournal;
    }
  | {
      status: "rolled-back" | "rollback-failed";
      preflight: Awaited<ReturnType<typeof preflightExecutionPlan>>;
      journal: ExecutionJournal;
      error: string;
    };

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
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

export async function runExecutionPlan(
  input: unknown,
  options: ExecutionRunnerOptions = {},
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
  // Sem um mecanismo específico de compensação, não declaramos
  // que ela foi revertida com sucesso.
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
