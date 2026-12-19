import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProjectConfigSchema } from "@vl-stack/contracts";
import { loadRegistry } from "@vl-stack/registry";
import { createExecutionPlan } from "./planner";

describe("Engine Planner", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "vl-stack-engine-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function createComponent(
    directory: string,
    manifest: Record<string, unknown>,
  ) {
    const componentPath = join(root, directory);

    await mkdir(componentPath, { recursive: true });
    await writeFile(
      join(componentPath, "manifest.json"),
      JSON.stringify(manifest, null, 2),
    );
  }

  function manifest(
    kind: string,
    id: string,
    options: {
      dependencies?: Array<{ kind: string; id: string }>;
      packageDependencies?: Record<string, string>;
      devPackageDependencies?: Record<string, string>;
      files?: Array<{ path: string; content: string }>;
    } = {},
  ) {
    return {
      schemaVersion: 1,
      kind,
      id,
      name: id,
      version: "1.0.0",
      description: `Componente ${id}`,
      files: options.files ?? [],
      dependencies: options.dependencies ?? [],
      packageDependencies: options.packageDependencies ?? {},
      devPackageDependencies: options.devPackageDependencies ?? {},
    };
  }

  async function createRegistry() {
    await createComponent(
      "packages/core",
      manifest("package", "core", {
        packageDependencies: {
          zod: "^4.1.0",
        },
      }),
    );

    await createComponent(
      "recipes/drizzle",
      manifest("recipe", "drizzle", {
        dependencies: [{ kind: "package", id: "core" }],
        packageDependencies: {
          "drizzle-orm": "^0.44.0",
        },
        devPackageDependencies: {
          "drizzle-kit": "^0.31.0",
        },
      }),
    );

    await createComponent(
      "applications/web",
      manifest("application", "web", {
        packageDependencies: {
          react: "^19.0.0",
        },
      }),
    );

    return loadRegistry(root);
  }

  function createConfig(
    selection: {
      applications?: string[];
      packages?: string[];
      recipes?: string[];
      presets?: string[];
    } = {},
  ) {
    return ProjectConfigSchema.parse({
      project: {
        name: "meu-projeto",
        scope: "@meu-projeto",
        description: "Projeto de teste",
      },
      packageManager: "pnpm",
      applications: selection.applications ?? ["web"],
      packages: selection.packages ?? ["core"],
      recipes: selection.recipes ?? ["drizzle"],
      presets: selection.presets ?? [],
    });
  }

  it("deve gerar um plano com os componentes resolvidos", async () => {
    const registry = await createRegistry();

    const plan = createExecutionPlan({
      projectRoot: "/tmp/meu-projeto",
      config: createConfig(),
      registry,
    });

    expect(plan.planVersion).toBe(1);
    expect(plan.project.name).toBe("meu-projeto");
    expect(plan.selectedComponents).toHaveLength(3);

    expect(plan.resolvedComponents.map((component) => component.id)).toEqual([
      "web",
      "core",
      "drizzle",
    ]);
  });

  it("deve renderizar arquivos de template usando o contexto do projeto", async () => {
    await createComponent(
      "applications/web",
      manifest("application", "web", {
        files: [
          {
            path: "README.md",
            content:
              "# {{project.name}}\n\n{{project.description}}\n{{project.packageManager}}",
          },
        ],
      }),
    );
    const registry = await loadRegistry(root);
    const plan = createExecutionPlan({
      projectRoot: "/tmp/meu-projeto",
      config: createConfig({
        applications: ["web"],
        packages: [],
        recipes: [],
        presets: [],
      }),
      registry,
    });

    expect(plan.operations).toContainEqual({
      type: "write-file",
      path: "README.md",
      content: "# meu-projeto\n\nProjeto de teste\npnpm",
    });
  });

  it("deve rejeitar caminhos de template que escapam da raiz", async () => {
    await createComponent(
      "applications/web",
      manifest("application", "web", {
        files: [{ path: "../outside.txt", content: "unsafe" }],
      }),
    );
    const registry = await loadRegistry(root);

    expect(() =>
      createExecutionPlan({
        projectRoot: "/tmp/meu-projeto",
        config: createConfig({
          applications: ["web"],
          packages: [],
          recipes: [],
          presets: [],
        }),
        registry,
      }),
    ).toThrow("Caminho de template inseguro");
  });

  it("deve rejeitar variáveis desconhecidas nos templates", async () => {
    await createComponent(
      "applications/web",
      manifest("application", "web", {
        files: [{ path: "README.md", content: "{{unknown.value}}" }],
      }),
    );
    const registry = await loadRegistry(root);

    expect(() =>
      createExecutionPlan({
        projectRoot: "/tmp/meu-projeto",
        config: createConfig({
          applications: ["web"],
          packages: [],
          recipes: [],
          presets: [],
        }),
        registry,
      }),
    ).toThrow('Variável de template desconhecida "unknown.value"');
  });

  it("deve rejeitar dois componentes que geram o mesmo caminho", async () => {
    await createComponent(
      "applications/web",
      manifest("application", "web", {
        files: [{ path: "README.md", content: "web" }],
      }),
    );
    await createComponent(
      "packages/core",
      manifest("package", "core", {
        files: [{ path: "README.md", content: "core" }],
      }),
    );
    const registry = await loadRegistry(root);

    expect(() =>
      createExecutionPlan({
        projectRoot: "/tmp/meu-projeto",
        config: createConfig({
          applications: ["web"],
          packages: ["core"],
          recipes: [],
          presets: [],
        }),
        registry,
      }),
    ).toThrow('Arquivo de template duplicado "README.md"');
  });

  it("deve consolidar dependências dos componentes", async () => {
    const registry = await createRegistry();

    const plan = createExecutionPlan({
      projectRoot: "/tmp/meu-projeto",
      config: createConfig(),
      registry,
    });

    expect(plan.operations).toHaveLength(2);

    expect(plan.operations[0]).toMatchObject({
      type: "write-file",
      path: "package.json",
    });

    const rootPackage = JSON.parse(
      (
        plan.operations[0] as Extract<
          (typeof plan.operations)[number],
          { type: "write-file" }
        >
      ).content,
    );

    expect(rootPackage.dependencies).toMatchObject({
      "drizzle-orm": "^0.44.0",
    });

    expect(plan.operations[1]).toEqual({
      type: "install-dependencies",
      packageManager: "pnpm",
      dependencies: {
        react: "^19.0.0",
        zod: "^4.1.0",
        "drizzle-orm": "^0.44.0",
      },
      devDependencies: {
        "drizzle-kit": "^0.31.0",
      },
      installTargets: ["."],
    });
  });

  it("deve evitar componentes repetidos na resolução", async () => {
    const registry = await createRegistry();

    const config = ProjectConfigSchema.parse({
      project: {
        name: "meu-projeto",
        scope: "@meu-projeto",
      },
      applications: [],
      packages: ["core"],
      recipes: ["drizzle"],
    });

    const plan = createExecutionPlan({
      projectRoot: "/tmp/meu-projeto",
      config,
      registry,
    });

    const componentKeys = plan.resolvedComponents.map(
      (component) => `${component.kind}:${component.id}`,
    );

    expect(new Set(componentKeys).size).toBe(componentKeys.length);
    expect(componentKeys).toEqual(["package:core", "recipe:drizzle"]);
  });

  it("deve rejeitar versões conflitantes da mesma dependência", async () => {
    await createComponent(
      "packages/core",
      manifest("package", "core", {
        packageDependencies: {
          zod: "^4.1.0",
        },
      }),
    );

    await createComponent(
      "applications/web",
      manifest("application", "web", {
        packageDependencies: {
          zod: "^3.0.0",
        },
      }),
    );

    const registry = await loadRegistry(root);

    const config = ProjectConfigSchema.parse({
      project: {
        name: "meu-projeto",
        scope: "@meu-projeto",
      },
      applications: ["web"],
      packages: ["core"],
    });

    expect(() =>
      createExecutionPlan({
        projectRoot: "/tmp/meu-projeto",
        config,
        registry,
      }),
    ).toThrow("Conflito de versões em dependencies");
  });

  it("deve produzir um plano sem operação de instalação quando não há dependências", async () => {
    await createComponent("packages/core", manifest("package", "core"));

    const registry = await loadRegistry(root);

    const config = ProjectConfigSchema.parse({
      project: {
        name: "meu-projeto",
        scope: "@meu-projeto",
      },
      packages: ["core"],
    });

    const plan = createExecutionPlan({
      projectRoot: "/tmp/meu-projeto",
      config,
      registry,
    });

    expect(plan.resolvedComponents).toHaveLength(1);
    expect(plan.operations).toEqual([]);
  });
});
