export { createExecutionPlan } from "./planner";
export { detectConflicts } from "./conflict-detector";
export { readProjectSnapshot } from "./project-snapshot";

export type {
  DependencyConflict,
  EngineInput,
  ExecutionPlan,
  InstallDependenciesOperation,
  PlanOperation,
  PlanConflict,
  ProjectSnapshot,
  WriteFileOperation,
} from "./types";
