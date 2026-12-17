import type {
  ComponentManifest,
  ComponentReference,
  ProjectConfig,
} from "@vl-stack/contracts";

export interface EngineInput {
  projectRoot: string;
  config: ProjectConfig;
  registry: {
    resolve(reference: ComponentReference): ComponentManifest[];
  };
}

export interface InstallDependenciesOperation {
  type: "install-dependencies";
  packageManager: ProjectConfig["packageManager"];
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  installTargets?: string[];
}

export interface WriteFileOperation {
  type: "write-file";
  path: string;
  content: string;
}

export type PlanOperation = InstallDependenciesOperation | WriteFileOperation;

export interface ExecutionPlan {
  planVersion: 1;
  project: {
    name: string;
    scope: string;
    description?: string;
    root: string;
    packageManager: ProjectConfig["packageManager"];
  };
  selectedComponents: ComponentReference[];
  resolvedComponents: ComponentManifest[];
  operations: PlanOperation[];
}

export interface DependencyConflict {
  packageName: string;
  existingVersion: string;
  conflictingVersion: string;
  dependencyType: "dependencies" | "devDependencies";
  component: string;
}

export interface ProjectSnapshot {
  files: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
}

export type ConflictCode =
  "UNSAFE_FILE_PATH" | "FILE_ALREADY_EXISTS" | "DEPENDENCY_VERSION_MISMATCH";

export interface PlanConflict {
  code: ConflictCode;
  severity: "error" | "warning";
  target: string;
  existing?: string;
  proposed?: string;
  message: string;
}

export type PlanValidationCode =
  | "INVALID_PLAN"
  | "INVALID_PLAN_VERSION"
  | "INVALID_PROJECT"
  | "INVALID_PACKAGE_MANAGER"
  | "INVALID_COMPONENT_REFERENCE"
  | "DUPLICATE_SELECTED_COMPONENT"
  | "MISSING_SELECTED_COMPONENT"
  | "INVALID_COMPONENT"
  | "DUPLICATE_RESOLVED_COMPONENT"
  | "MISSING_COMPONENT_DEPENDENCY"
  | "UNREFERENCED_RESOLVED_COMPONENT"
  | "INVALID_OPERATION"
  | "UNSAFE_FILE_PATH"
  | "DUPLICATE_FILE_OPERATION"
  | "DUPLICATE_INSTALL_OPERATION"
  | "INVALID_PACKAGE_NAME"
  | "INVALID_PACKAGE_VERSION"
  | "DEPENDENCY_GROUP_COLLISION"
  | "EMPTY_INSTALL_OPERATION";

export interface PlanValidationIssue {
  code: PlanValidationCode;
  severity: "error" | "warning";
  path: string;
  message: string;
}

export interface PlanValidationResult {
  valid: boolean;
  errors: PlanValidationIssue[];
  warnings: PlanValidationIssue[];
}
