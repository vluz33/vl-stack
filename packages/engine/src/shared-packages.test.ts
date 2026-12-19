import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ProjectConfigSchema } from "@vl-stack/contracts";
import { loadRegistry } from "@vl-stack/registry";
import { prepareProject } from "./project-generator";

const catalogPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../catalog",
);

describe("Shared packages do catálogo", () => {
  it("carrega e compõe core, db, auth, notifications e ui", async () => {
    const registry = await loadRegistry(catalogPath);
    const config = ProjectConfigSchema.parse({
      project: {
        name: "projeto-exemplo",
        scope: "@projeto-exemplo",
        description: "Projeto de teste",
      },
      packageManager: "pnpm",
      applications: [],
      packages: ["core", "db", "auth", "notifications", "ui"],
      recipes: [],
      presets: [],
    });
    const prepared = prepareProject({
      projectRoot: "/tmp/projeto-exemplo",
      config,
      registry,
    });
    const files = prepared.plan.operations.filter(
      (operation) => operation.type === "write-file",
    );
    const paths = files.map((operation) => operation.path);

    expect(prepared.summary.selectedComponents).toBe(5);
    expect(prepared.summary.resolvedComponents).toBe(5);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toContain("packages/core/src/result.ts");
    expect(paths).toContain("packages/db/src/client.ts");
    expect(paths).toContain("packages/auth/src/server.ts");
    expect(paths).toContain("packages/notifications/src/web.ts");
    expect(paths).toContain("packages/ui/web/button.tsx");
    expect(paths).toContain("packages/ui/mobile/index.ts");

    const authPackage = files.find(
      (operation) =>
        operation.type === "write-file" &&
        operation.path === "packages/auth/package.json",
    );
    expect(authPackage?.type).toBe("write-file");
    if (authPackage?.type === "write-file") {
      expect(JSON.parse(authPackage.content).name).toBe(
        "@projeto-exemplo/auth",
      );
    }
    const install = prepared.plan.operations.find(
      (operation) => operation.type === "install-dependencies",
    );
    expect(install?.type).toBe("install-dependencies");
    if (install?.type === "install-dependencies") {
      expect(install.dependencies).toMatchObject({
        zod: "^4.1.0",
        "drizzle-orm": "^0.44.0",
        "better-auth": "^1.3.0",
        "web-push": "^3.6.7",
      });
      expect(install.devDependencies).toMatchObject({ typescript: "^5.9.0" });
    }
  });
});
