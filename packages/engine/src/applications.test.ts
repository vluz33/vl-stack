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

describe("Applications do catálogo", () => {
  it("carrega e compõe web, manager, mobile e backend sem colisões", async () => {
    const registry = await loadRegistry(catalogPath);
    const config = ProjectConfigSchema.parse({
      project: {
        name: "projeto-exemplo",
        scope: "@projeto-exemplo",
        description: "Projeto de teste",
      },
      packageManager: "pnpm",
      applications: ["web", "manager", "mobile", "backend"],
      packages: [],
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

    expect(prepared.summary.selectedComponents).toBe(4);
    expect(prepared.summary.resolvedComponents).toBe(4);
    expect(prepared.summary.files).toBe(29);
    expect(new Set(paths).size).toBe(paths.length);
    expect(paths).toContain("apps/web/src/routes/index.tsx");
    expect(paths).toContain("apps/manager/src/routes/index.tsx");
    expect(paths).toContain("apps/mobile/app/index.tsx");
    expect(paths).toContain("apps/backend/src/index.ts");

    const mobilePackage = files.find(
      (operation) =>
        operation.type === "write-file" &&
        operation.path === "apps/mobile/package.json",
    );
    expect(mobilePackage?.type).toBe("write-file");
    if (mobilePackage?.type === "write-file") {
      expect(JSON.parse(mobilePackage.content).name).toBe(
        "@projeto-exemplo/mobile",
      );
    }
  });
});
