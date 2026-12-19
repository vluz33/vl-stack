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
