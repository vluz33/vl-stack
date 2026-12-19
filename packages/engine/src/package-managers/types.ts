import type { ProjectConfig } from "@vl-stack/contracts/project";

export type PackageManager = ProjectConfig["packageManager"];

export interface PackageManagerDefinition {
  name: PackageManager;
  installCommand: string;
  installArgs: string[];
  lockfile: string;
  workspaceConfig: "pnpm-workspace.yaml" | "package.json";
}
