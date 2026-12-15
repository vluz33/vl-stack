export { createExecutionPlan } from "./planner";
export { detectConflicts } from "./conflict-detector";
export { readProjectSnapshot } from "./project-snapshot";
export { validateExecutionPlan } from "./validator";
export { preflightExecutionPlan } from "./preflight";

export type {
  DependencyConflict,
  EngineInput,
  ExecutionPlan,
  InstallDependenciesOperation,
  PlanOperation,
  PlanConflict,
  PlanValidationCode,
  PlanValidationIssue,
  PlanValidationResult,
  ProjectSnapshot,
  WriteFileOperation,
} from "./types";

export type {
  ExecutionPreflightResult,
  PreflightError,
} from "./preflight";
