export { createExecutionPlan } from "./planner";
export { detectConflicts } from "./conflict-detector";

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
