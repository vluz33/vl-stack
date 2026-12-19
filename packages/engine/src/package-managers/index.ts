import type {
  PackageManager,
  PackageManagerDefinition,
} from "./types";

export type {
  PackageManager,
  PackageManagerDefinition,
} from "./types";

const packageManagers: Record<PackageManager, PackageManagerDefinition> = {
  pnpm: {
    name: "pnpm",
    installCommand: "pnpm",
    installArgs: ["install"],
    lockfile: "pnpm-lock.yaml",
    workspaceConfig: "pnpm-workspace.yaml",
  },
  npm: {
    name: "npm",
    installCommand: "npm",
    installArgs: ["install"],
    lockfile: "package-lock.json",
    workspaceConfig: "package.json",
  },
  yarn: {
    name: "yarn",
    installCommand: "yarn",
    installArgs: ["install"],
    lockfile: "yarn.lock",
    workspaceConfig: "package.json",
  },
  bun: {
    name: "bun",
    installCommand: "bun",
    installArgs: ["install"],
    lockfile: "bun.lock",
    workspaceConfig: "package.json",
  },
};

export function getPackageManagerDefinition(
  manager: PackageManager,
): PackageManagerDefinition {
  return packageManagers[manager];
}

export function getInstallCommand(
  manager: PackageManager,
): { command: string; args: string[] } {
  const definition = getPackageManagerDefinition(manager);

  return {
    command: definition.installCommand,
    args: [...definition.installArgs],
  };
}
