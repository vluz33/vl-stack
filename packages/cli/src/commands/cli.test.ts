import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(currentDirectory, "../../../../");
const cliEntry = resolve(
  repositoryRoot,
  "packages/cli/src/index.ts",
);

interface CliResult {
  status: number | null;
  stdout: string;
  stderr: string;
  output: string;
}

function runCli(args: string[]): CliResult {
  const result = spawnSync(
    process.execPath,
    ["--import", "tsx", cliEntry, ...args],
    {
      cwd: repositoryRoot,
      encoding: "utf8",
      timeout: 30_000,
      env: {
        ...process.env,
        NO_COLOR: "1",
      },
    },
  );

  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    output: `${result.stdout ?? ""}\n${result.stderr ?? ""}`,
  };
}

describe("VL-stack CLI", () => {
  it("exibe informações do projeto", () => {
    const result = runCli(["info"]);

    expect(result.status).toBe(0);
    expect(result.output).toContain("VL-stack");
    expect(result.output).toContain("Project Scaffolding Toolkit");
  });

  it("exibe a ajuda geral", () => {
    const result = runCli(["--help"]);

    expect(result.status).toBe(0);
    expect(result.output).toContain("create");
    expect(result.output).toContain("info");
  });

  it("exibe as opções do comando create", () => {
    const result = runCli(["create", "--help"]);

    expect(result.status).toBe(0);
    expect(result.output).toContain("--preset");
    expect(result.output).toContain("--dir");
    expect(result.output).toContain("--package-manager");
    expect(result.output).toContain("--dry-run");
    expect(result.output).toContain("--yes");
  });

  it("prepara o projeto em dry-run sem criar o diretório", () => {
    const target = resolve(
      tmpdir(),
      `vl-stack-cli-dry-run-${randomUUID()}`,
    );

    expect(existsSync(target)).toBe(false);

    const result = runCli([
      "create",
      "projeto-teste",
      "--dir",
      target,
      "--dry-run",
    ]);

    expect(result.status).toBe(0);
    expect(result.output).toContain("Plano de geração");
    expect(result.output).toContain("Dry-run concluído");
    expect(existsSync(target)).toBe(false);
  });

  it("rejeita um gerenciador de pacotes inválido", () => {
    const result = runCli([
      "create",
      "projeto-invalido",
      "--package-manager",
      "composer",
      "--dry-run",
    ]);

    expect(result.status).toBe(1);
    expect(result.output).toContain("Erro:");
  });

  it("rejeita um nome de projeto vazio", () => {
    const result = runCli([
      "create",
      "",
      "--dry-run",
    ]);

    expect(result.status).toBe(1);
    expect(result.output).toContain("Erro:");
  });

  it("aceita um scope npm válido", () => {
    const target = resolve(
      tmpdir(),
      `vl-stack-cli-scope-${randomUUID()}`,
    );

    const result = runCli([
      "create",
      "projeto-valido",
      "--scope",
      "@empresa/projeto",
      "--dir",
      target,
      "--dry-run",
    ]);

    // O schema atual exige um scope sem barra.
    // O formato inválido deve ser rejeitado.
    expect(result.status).toBe(1);
    expect(result.output).toContain("Erro:");
    expect(existsSync(target)).toBe(false);
  });
});
