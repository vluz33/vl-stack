import type {
  ExecutionPlan,
  PlanConflict,
  PlanValidationResult,
  ProjectSnapshot,
} from "./types";

import { detectConflicts } from "./conflict-detector";
import { readProjectSnapshot } from "./project-snapshot";
import { validateExecutionPlan } from "./validator";

export interface PreflightError {
  code: "SNAPSHOT_READ_FAILED";
  message: string;
}

export interface ExecutionPreflightResult {
  ready: boolean;
  validation: PlanValidationResult;
  conflicts: PlanConflict[];
  errors: PreflightError[];
  snapshot?: ProjectSnapshot;
}

/**
 * Verifica se um plano está pronto para execução.
 *
 * Esta função não modifica arquivos, instala dependências
 * nem executa comandos. Ela apenas valida e inspeciona o projeto.
 */
export async function preflightExecutionPlan(
  input: unknown,
): Promise<ExecutionPreflightResult> {
  const validation = validateExecutionPlan(input);

  if (!validation.valid) {
    return {
      ready: false,
      validation,
      conflicts: [],
      errors: [],
    };
  }

  const plan = input as ExecutionPlan;

  let snapshot: ProjectSnapshot;

  try {
    snapshot = await readProjectSnapshot(plan.project.root, plan);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Falha desconhecida ao ler o estado atual do projeto.";

    return {
      ready: false,
      validation,
      conflicts: [],
      errors: [
        {
          code: "SNAPSHOT_READ_FAILED",
          message,
        },
      ],
    };
  }

  const conflicts = detectConflicts(plan, snapshot);

  const hasBlockingConflicts = conflicts.some(
    (conflict) => conflict.severity === "error",
  );

  return {
    ready: !hasBlockingConflicts,
    validation,
    conflicts,
    errors: [],
    snapshot,
  };
}
