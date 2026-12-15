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
}

export interface WriteFileOperation {
  type: "write-file";
  path: string;
  content: string;
}

export type PlanOperation =
  | InstallDependenciesOperation
  | WriteFileOperation;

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
  | "UNSAFE_FILE_PATH"
  | "FILE_ALREADY_EXISTS"
  | "DEPENDENCY_VERSION_MISMATCH";

export interface PlanConflict {
  code: ConflictCode;
  severity: "error" | "warning";
  target: string;
  existing?: string;
  proposed?: string;
  message: string;
}
