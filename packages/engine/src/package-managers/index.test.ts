import { describe, expect, it } from "vitest";
import {
  getInstallCommand,
  getPackageManagerDefinition,
} from "./index";

describe("package managers", () => {
  it.each([
    ["pnpm", "pnpm", "pnpm-lock.yaml", "pnpm-workspace.yaml"],
    ["npm", "npm", "package-lock.json", "package.json"],
    ["yarn", "yarn", "yarn.lock", "package.json"],
    ["bun", "bun", "bun.lock", "package.json"],
  ] as const)(
    "returns the correct configuration for %s",
    (manager, command, lockfile, workspaceConfig) => {
      const definition = getPackageManagerDefinition(manager);

      expect(definition.name).toBe(manager);
      expect(definition.installCommand).toBe(command);
      expect(definition.installArgs).toEqual(["install"]);
      expect(definition.lockfile).toBe(lockfile);
      expect(definition.workspaceConfig).toBe(workspaceConfig);
    },
  );

  it.each(["pnpm", "npm", "yarn", "bun"] as const)(
    "returns the install command for %s",
    (manager) => {
      expect(getInstallCommand(manager)).toEqual({
        command: manager,
        args: ["install"],
      });
    },
  );
});
