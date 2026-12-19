import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ProjectConfigSchema,
  type ComponentManifest,
} from "@vl-stack/contracts";
import { generateProject, prepareProject } from "./project-generator";

const component: ComponentManifest = {
  schemaVersion: 1,
  kind: "application",
  id: "web",
  name: "Web",
  version: "1.0.0",
  description: "Aplicação web de teste",
  files: [
    {
      path: "README.md",
      content: "# {{project.name}}\n{{project.description}}",
    },
  ],
  dependencies: [],
  packageDependencies: {},
  devPackageDependencies: {},
};

describe("Project Generator", () => {
  let projectRoot: string;

  beforeEach(async () => {
    projectRoot = await mkdtemp(join(tmpdir(), "vl-stack-generator-"));
  });

  afterEach(async () => {
    await rm(projectRoot, { recursive: true, force: true });
  });

  function input() {
    return {
      projectRoot,
      config: ProjectConfigSchema.parse({
        project: {
          name: "app-teste",
          scope: "@app-teste",
          description: "Projeto criado pelo gerador",
        },
        applications: ["web"],
        packages: [],
        recipes: [],
        presets: [],
      }),
      registry: {
        resolve: () => [component],
      },
    };
  }

  it("prepara plano e resumo sem escrever arquivos", async () => {
    const prepared = prepareProject(input());

    expect(prepared.summary).toEqual({
      selectedComponents: 1,
      resolvedComponents: 1,
      files: 1,
      dependencies: 0,
      devDependencies: 0,
    });
    expect(prepared.plan.operations).toEqual([
      {
        type: "write-file",
        path: "README.md",
        content: "# app-teste\nProjeto criado pelo gerador",
      },
    ]);

    await expect(
      readFile(join(projectRoot, "README.md"), "utf8"),
    ).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("executa o plano preparado pelo fluxo transacional", async () => {
    const result = await generateProject(input(), {
      saveJournal: async () => undefined,
    });

    expect(result.execution.status).toBe("completed");
    expect(result.summary.files).toBe(1);
    await expect(
      readFile(join(projectRoot, "README.md"), "utf8"),
    ).resolves.toBe("# app-teste\nProjeto criado pelo gerador");
  });
});
