import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Command } from "commander";

import { ProjectConfigSchema } from "@vl-stack/contracts";
import {
  generateProject,
  prepareProject,
} from "@vl-stack/engine";
import { loadRegistry } from "@vl-stack/registry";

type PackageManager = "pnpm" | "npm" | "yarn" | "bun";

interface CreateOptions {
  description?: string;
  scope?: string;
  preset: string;
  dir?: string;
  packageManager: PackageManager;
  dryRun?: boolean;
  yes?: boolean;
}

function getCatalogPath(): string {
  const currentDirectory = dirname(fileURLToPath(import.meta.url));

  // Código-fonte: packages/cli/src/commands
  // Build:        packages/cli/dist
  const candidates = [
    resolve(currentDirectory, "../../../../catalog"),
    resolve(currentDirectory, "../../../catalog"),
  ];

  return candidates.find((candidate) => existsSync(candidate))
    ?? candidates[0]!;
}

function defaultScope(name: string): string {
  const normalized = name
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "");

  if (!normalized) {
    throw new Error("Não foi possível gerar um scope válido a partir do nome.");
  }

  return `@${normalized}`;
}

function printPlan(
  prepared: ReturnType<typeof prepareProject>,
  projectRoot: string,
): void {
  const { plan, summary } = prepared;

  console.log("");
  console.log("Plano de geração");
  console.log("----------------");
  console.log(`Destino: ${projectRoot}`);
  console.log(`Componentes selecionados: ${summary.selectedComponents}`);
  console.log(`Componentes resolvidos: ${summary.resolvedComponents}`);
  console.log(`Arquivos planejados: ${summary.files}`);
  console.log(`Dependências: ${summary.dependencies}`);
  console.log(`Dependências de desenvolvimento: ${summary.devDependencies}`);

  console.log("");
  console.log("Componentes:");

  for (const component of plan.resolvedComponents) {
    console.log(`  - ${component.kind}:${component.id}`);
  }

  console.log("");
}

async function confirmGeneration(): Promise<boolean> {
  const terminal = createInterface({ input: stdin, output: stdout });

  try {
    const answer = await terminal.question(
      "Deseja executar este plano? [s/N] ",
    );

    return ["s", "sim", "y", "yes"].includes(
      answer.trim().toLowerCase(),
    );
  } finally {
    terminal.close();
  }
}

function initializeGit(projectRoot: string): void {
  const result = spawnSync("git", ["init"], {
    cwd: projectRoot,
    encoding: "utf8",
    stdio: "pipe",
  });

  if (result.error) {
    throw new Error(
      `O projeto foi gerado, mas não foi possível inicializar o Git: ${result.error.message}`,
    );
  }

  if (result.status !== 0) {
    throw new Error(
      [
        "O projeto foi gerado, mas git init falhou.",
        result.stderr?.trim(),
        result.stdout?.trim(),
      ]
        .filter(Boolean)
        .join("\n"),
    );
  }

  console.log("Repositório Git inicializado.");
}

function printExecutionFailure(result: Awaited<ReturnType<typeof generateProject>>): void {
  const execution = result.execution;

  console.error("");
  console.error(`Geração não concluída: ${execution.status}`);

  if ("error" in execution) {
    console.error(execution.error);
  }

  if (execution.status === "blocked") {
    for (const conflict of execution.preflight.conflicts) {
      console.error(`- ${conflict.message}`);
    }

    for (const error of execution.preflight.errors) {
      console.error(`- ${error.message}`);
    }

    for (const issue of execution.preflight.validation.errors) {
      console.error(`- ${issue.path}: ${issue.message}`);
    }
  }

  if (execution.status === "recovery-required") {
    console.error(`Persistência: ${execution.persistenceError}`);
    console.error(
      `Journal: ${execution.journal.id}`,
    );
  }
}

export function registerCreateCommand(program: Command): void {
  program
    .command("create")
    .description("Cria um projeto a partir de um preset do catálogo")
    .argument("<name>", "Nome do projeto")
    .option("-d, --description <text>", "Descrição do projeto")
    .option("-s, --scope <scope>", "Scope npm do monorepo")
    .option("-p, --preset <id>", "Preset do catálogo", "fullstack")
    .option("--dir <path>", "Diretório de destino")
    .option(
      "--package-manager <manager>",
      "Gerenciador: pnpm, npm, yarn ou bun",
      "pnpm",
    )
    .option("--dry-run", "Exibe o plano sem criar arquivos")
    .option("-y, --yes", "Confirma a geração sem perguntar")
    .action(async (name: string, options: CreateOptions) => {
      try {
        const config = ProjectConfigSchema.parse({
          project: {
            name,
            scope: options.scope ?? defaultScope(name),
            description: options.description,
          },
          packageManager: options.packageManager,
          applications: [],
          packages: [],
          recipes: [],
          presets: [options.preset],
        });

        const projectRoot = resolve(
          process.cwd(),
          options.dir ?? name,
        );

        console.log("");
        console.log("VL-stack | Create");
        console.log(`Preset: ${options.preset}`);

        const registry = await loadRegistry(getCatalogPath());

        const input = {
          projectRoot,
          config,
          registry,
        };

        // A preparação não escreve arquivos nem executa comandos.
        const prepared = prepareProject(input);

        printPlan(prepared, projectRoot);

        if (options.dryRun) {
          console.log("Dry-run concluído. Nenhuma alteração foi realizada.");
          return;
        }

        if (!options.yes && !(await confirmGeneration())) {
          console.log("Geração cancelada.");
          return;
        }

        // O Runner exige uma raiz existente para executar o preflight.
        await mkdir(projectRoot, { recursive: true });

        console.log("");
        console.log("Executando plano pelo Engine...");

        const result = await generateProject(input);

        if (result.execution.status !== "completed") {
          printExecutionFailure(result);
          process.exitCode = 1;
          return;
        }

        console.log("");
        console.log("Projeto gerado com sucesso.");

        // O requisito de inicialização Git é aplicado após a conclusão
        // transacional do plano de geração.
        initializeGit(projectRoot);

        console.log("");
        console.log("Próximos passos:");
        console.log(`  cd "${projectRoot}"`);
        console.log(`  ${config.packageManager} install`);
        console.log("");
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error);

        console.error("");
        console.error(`Erro: ${message}`);
        process.exitCode = 1;
      }
    });
}
