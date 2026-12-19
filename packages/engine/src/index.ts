export { createExecutionPlan } from "./planner";
export { prepareProject, generateProject } from "./project-generator";
export type {
  PreparedProject,
  GenerateProjectResult,
  ProjectGenerationSummary,
} from "./project-generator";
export { detectConflicts } from "./conflict-detector";
export { readProjectSnapshot } from "./project-snapshot";
export { validateExecutionPlan } from "./validator";
export { preflightExecutionPlan } from "./preflight";

export {
  createExecutionJournal,
  transitionExecutionJournal,
} from "./execution-journal";

export {
  saveExecutionJournal,
  loadExecutionJournal,
  listExecutionJournals,
} from "./journal-store";

export { writePlannedFile, rollbackFileWrite } from "./file-writer";

export { executePlanOperation, executeCommand } from "./operation-executor";
export { runExecutionPlan } from "./execution-runner";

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

export type { ExecutionPreflightResult, PreflightError } from "./preflight";

export type {
  ExecutionJournal,
  JournalEvent,
  JournalOperation,
  JournalOperationStatus,
  JournalStatus,
} from "./execution-journal";

export type { FileWriteReceipt, FileWriteResult } from "./file-writer";

export type {
  CommandExecutor,
  CommandResult,
  OperationExecutionResult,
} from "./operation-executor";

export type {
  ExecutionRunnerOptions,
  ExecutionRunResult,
} from "./execution-runner";

export { acquireProjectExecutionLock } from "./project-lock";
export type { ProjectLock } from "./project-lock";

export {
  getPackageManagerDefinition,
  getInstallCommand,
} from "./package-managers";

export type {
  PackageManager,
  PackageManagerDefinition,
} from "./package-managers";
