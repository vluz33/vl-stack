import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ProjectConfigSchema } from "@vl-stack/contracts";
import { loadRegistry } from "@vl-stack/registry";
import { prepareProject } from "./project-generator";

describe("fullstack preset", () => {
  it("resolves the complete application and shared-package stack", async () => {
    const catalogPath = join(
      dirname(fileURLToPath(import.meta.url)),
      "../../../catalog",
    );
    const registry = await loadRegistry(catalogPath);
    const config = ProjectConfigSchema.parse({
      project: {
        name: "acme-platform",
        scope: "@acme-platform",
        description: "Plataforma de exemplo",
      },
      packageManager: "pnpm",
      applications: [],
      packages: [],
      recipes: [],
      presets: ["fullstack"],
    });
    const prepared = prepareProject({
      projectRoot: "/tmp/acme-platform",
      config,
      registry,
    });
    const ids = prepared.plan.resolvedComponents.map(
      (component) => component.id,
    );
    for (const id of [
      "fullstack",
      "web",
      "manager",
      "mobile",
      "backend",
      "core",
      "db",
      "auth",
      "notifications",
      "ui",
      "drizzle",
    ]) {
      expect(ids).toContain(id);
    }
    const paths = prepared.plan.operations
      .filter((op) => op.type === "write-file")
      .map((op) => op.path);
    for (const path of [
      "package.json",
      "pnpm-workspace.yaml",
      "turbo.json",
      "tsconfig.base.json",
      "tsconfig.json",
      ".gitignore",
      "README.md",
      "docs/architecture.md",
      "docs/fullstack-preset.md",
      "apps/web/package.json",
      "apps/manager/package.json",
      "apps/mobile/package.json",
      "apps/backend/package.json",
      "packages/core/package.json",
      "packages/db/package.json",
      "packages/auth/package.json",
      "packages/notifications/package.json",
      "packages/ui/package.json",
    ]) {
      expect(paths).toContain(path);
    }
    expect(new Set(paths).size).toBe(paths.length);
    const rootPkg = prepared.plan.operations.find(
      (op) => op.type === "write-file" && op.path === "package.json",
    );
    expect(rootPkg).toBeDefined();
    if (rootPkg?.type === "write-file")
      expect(rootPkg.content).toContain('"name": "acme-platform"');
    const readme = prepared.plan.operations.find(
      (op) => op.type === "write-file" && op.path === "README.md",
    );
    expect(readme).toBeDefined();
    if (readme?.type === "write-file") {
      expect(readme.content).toContain("# acme-platform");
      expect(readme.content).toContain("Plataforma de exemplo");
    }
  });
});

describe.each([
  ["pnpm", "pnpm-workspace.yaml"],
  ["npm", "package.json"],
  ["yarn", "package.json"],
  ["bun", "package.json"],
] as const)("workspace com %s", (packageManager, workspaceFile) => {
  it("gera somente a configuração de workspace correspondente", async () => {
    const catalogPath = join(
      dirname(fileURLToPath(import.meta.url)),
      "../../../catalog",
    );
    const registry = await loadRegistry(catalogPath);
    const config = ProjectConfigSchema.parse({
      project: {
        name: "acme-platform",
        scope: "@acme-platform",
        description: "Plataforma de exemplo",
      },
      packageManager,
      applications: [],
      packages: [],
      recipes: [],
      presets: ["fullstack"],
    });

    const prepared = prepareProject({
      projectRoot: "/tmp/acme-platform",
      config,
      registry,
    });

    const files = prepared.plan.operations.filter(
      (operation) => operation.type === "write-file",
    );

    const paths = files.map((operation) => operation.path);

    if (packageManager === "pnpm") {
      expect(paths).toContain("pnpm-workspace.yaml");
    } else {
      expect(paths).not.toContain("pnpm-workspace.yaml");
    }

    expect(paths).toContain(workspaceFile);

    const rootPackage = files.find(
      (operation) =>
        operation.path === "package.json" && operation.type === "write-file",
    );

    expect(rootPackage).toBeDefined();

    if (rootPackage?.type === "write-file") {
      const manifest = JSON.parse(rootPackage.content) as {
        workspaces?: string[];
      };

      if (packageManager === "pnpm") {
        expect(manifest.workspaces).toBeUndefined();
      } else {
        expect(manifest.workspaces).toEqual(["apps/*", "packages/*"]);
      }
    }

    const install = prepared.plan.operations.find(
      (operation) => operation.type === "install-dependencies",
    );

    expect(install).toMatchObject({
      type: "install-dependencies",
      packageManager,
      installTargets: ["."],
    });
  });
});

describe.each([
  ["pnpm", true],
  ["npm", false],
  ["yarn", false],
  ["bun", false],
] as const)("metadados do preset com %s", (packageManager, keepsPin) => {
  it("gera package.json e README compatíveis com o gerenciador", async () => {
    const catalogPath = join(
      dirname(fileURLToPath(import.meta.url)),
      "../../../catalog",
    );
    const registry = await loadRegistry(catalogPath);
    const config = ProjectConfigSchema.parse({
      project: {
        name: "acme-platform",
        scope: "@acme-platform",
        description: "Plataforma de exemplo",
      },
      packageManager,
      applications: [],
      packages: [],
      recipes: [],
      presets: ["fullstack"],
    });

    const prepared = prepareProject({
      projectRoot: "/tmp/acme-platform",
      config,
      registry,
    });

    const files = prepared.plan.operations.filter(
      (operation) => operation.type === "write-file",
    );

    const rootPackage = files.find(
      (operation) => operation.path === "package.json",
    );
    const readme = files.find((operation) => operation.path === "README.md");

    expect(rootPackage).toBeDefined();
    expect(readme).toBeDefined();

    if (rootPackage?.type === "write-file") {
      const manifest = JSON.parse(rootPackage.content);

      if (keepsPin) {
        expect(manifest.packageManager).toBe("pnpm@10.28.0");
      } else {
        expect(manifest.packageManager).toBeUndefined();
      }
    }

    if (readme?.type === "write-file") {
      expect(readme.content).toContain(`${packageManager} install`);
      expect(readme.content).toContain(`${packageManager} dev`);

      if (packageManager !== "pnpm") {
        expect(readme.content).not.toContain("pnpm");
      }
    }

    const architecture = files.find(
      (operation) => operation.path === "docs/architecture.md",
    );

    expect(architecture).toBeDefined();

    if (architecture?.type === "write-file") {
      expect(architecture.content).toContain(
        "O gerenciador de pacotes selecionado gerencia o workspace;",
      );
    }
  });
});

describe.each([
  ["pnpm", true],
  ["npm", false],
  ["yarn", false],
  ["bun", false],
] as const)("metadados do preset com %s", (packageManager, keepsPin) => {
  it("gera package.json e README compatíveis com o gerenciador", async () => {
    const catalogPath = join(
      dirname(fileURLToPath(import.meta.url)),
      "../../../catalog",
    );
    const registry = await loadRegistry(catalogPath);
    const config = ProjectConfigSchema.parse({
      project: {
        name: "acme-platform",
        scope: "@acme-platform",
        description: "Plataforma de exemplo",
      },
      packageManager,
      applications: [],
      packages: [],
      recipes: [],
      presets: ["fullstack"],
    });

    const prepared = prepareProject({
      projectRoot: "/tmp/acme-platform",
      config,
      registry,
    });

    const files = prepared.plan.operations.filter(
      (operation) => operation.type === "write-file",
    );

    const rootPackage = files.find(
      (operation) => operation.path === "package.json",
    );
    const readme = files.find((operation) => operation.path === "README.md");

    expect(rootPackage).toBeDefined();
    expect(readme).toBeDefined();

    if (rootPackage?.type === "write-file") {
      const manifest = JSON.parse(rootPackage.content);

      if (keepsPin) {
        expect(manifest.packageManager).toBe("pnpm@10.28.0");
      } else {
        expect(manifest.packageManager).toBeUndefined();
      }
    }

    if (readme?.type === "write-file") {
      expect(readme.content).toContain(`${packageManager} install`);
      expect(readme.content).toContain(`${packageManager} dev`);

      if (packageManager !== "pnpm") {
        expect(readme.content).not.toContain("pnpm");
      }
    }

    const architecture = files.find(
      (operation) => operation.path === "docs/architecture.md",
    );

    expect(architecture).toBeDefined();

    if (architecture?.type === "write-file") {
      expect(architecture.content).toContain(
        "O gerenciador de pacotes selecionado gerencia o workspace;",
      );
    }
  });
});
