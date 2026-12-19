import { createExecutionPlan } from "./planner";
import {
  runExecutionPlan,
  type ExecutionRunnerOptions,
  type ExecutionRunResult,
} from "./execution-runner";
import type { EngineInput, ExecutionPlan } from "./types";

export interface ProjectGenerationSummary {
  selectedComponents: number;
  resolvedComponents: number;
  files: number;
  dependencies: number;
  devDependencies: number;
}

export interface PreparedProject {
  plan: ExecutionPlan;
  summary: ProjectGenerationSummary;
}

export interface GenerateProjectResult extends PreparedProject {
  execution: ExecutionRunResult;
}

/**
 * Compõe e prepara um projeto sem modificar o sistema de arquivos.
 * O plano pode ser exibido, inspecionado e aprovado antes da execução.
 */
export function prepareProject(input: EngineInput): PreparedProject {
  const plan = createExecutionPlan(input);
  const installOperation = plan.operations.find(
    (operation) => operation.type === "install-dependencies",
  );

  return {
    plan,
    summary: {
      selectedComponents: plan.selectedComponents.length,
      resolvedComponents: plan.resolvedComponents.length,
      files: plan.operations.filter(
        (operation) => operation.type === "write-file",
      ).length,
      dependencies:
        installOperation?.type === "install-dependencies"
          ? Object.keys(installOperation.dependencies).length
          : 0,
      devDependencies:
        installOperation?.type === "install-dependencies"
          ? Object.keys(installOperation.devDependencies).length
          : 0,
    },
  };
}

/**
 * Gera um projeto usando o fluxo transacional existente do Engine.
 * A chamada é explícita: quem a invoca autoriza a execução do plano.
 */
export async function generateProject(
  input: EngineInput,
  options: ExecutionRunnerOptions = {},
): Promise<GenerateProjectResult> {
  const prepared = prepareProject(input);
  const execution = await runExecutionPlan(prepared.plan, options);

  return { ...prepared, execution };
}
