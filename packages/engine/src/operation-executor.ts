import { spawn } from "node:child_process";

import {
  rollbackFileWrite,
  writePlannedFile,
  type FileWriteReceipt,
} from "./file-writer";
import type { PlanOperation } from "./types";

export interface CommandResult {
  stdout: string;
  stderr: string;
}

export type CommandExecutor = (
  command: string,
  args: string[],
  cwd: string,
) => Promise<CommandResult>;

export interface OperationExecutionResult {
  rollback?: () => Promise<void>;
  reversible: boolean;
}

export const executeCommand: CommandExecutor = (command, args, cwd) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    });

    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });

    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.once("error", (error) => {
      reject(
        new Error(`Não foi possível executar ${command}: ${error.message}`, {
          cause: error,
        }),
      );
    });

    child.once("close", (code, signal) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }

      reject(
        new Error(
          [
            `Comando ${command} terminou sem sucesso.`,
            `Código de saída: ${String(code)}.`,
            signal ? `Sinal: ${signal}.` : "",
            stderr.trim(),
          ]
            .filter(Boolean)
            .join("\n"),
        ),
      );
    });
  });

function getInstallCommands(
  operation: Extract<PlanOperation, { type: "install-dependencies" }>,
): Array<{ command: string; args: string[] }> {
  const dependencies = Object.entries(operation.dependencies).map(
    ([name, version]) => `${name}@${version}`,
  );

  const devDependencies = Object.entries(operation.devDependencies).map(
    ([name, version]) => `${name}@${version}`,
  );

  const commands: Array<{ command: string; args: string[] }> = [];
  const manager = operation.packageManager;

  if (dependencies.length > 0) {
    switch (manager) {
      case "pnpm":
        commands.push({ command: "pnpm", args: ["add", ...dependencies] });
        break;
      case "npm":
        commands.push({ command: "npm", args: ["install", ...dependencies] });
        break;
      case "yarn":
        commands.push({ command: "yarn", args: ["add", ...dependencies] });
        break;
      case "bun":
        commands.push({ command: "bun", args: ["add", ...dependencies] });
        break;
    }
  }

  if (devDependencies.length > 0) {
    switch (manager) {
      case "pnpm":
        commands.push({
          command: "pnpm",
          args: ["add", "--save-dev", ...devDependencies],
        });
        break;
      case "npm":
        commands.push({
          command: "npm",
          args: ["install", "--save-dev", ...devDependencies],
        });
        break;
      case "yarn":
        commands.push({
          command: "yarn",
          args: ["add", "--dev", ...devDependencies],
        });
        break;
      case "bun":
        commands.push({
          command: "bun",
          args: ["add", "--dev", ...devDependencies],
        });
        break;
    }
  }

  return commands;
}

export async function executePlanOperation(
  projectRoot: string,
  operation: PlanOperation,
  commandExecutor: CommandExecutor = executeCommand,
): Promise<OperationExecutionResult> {
  if (operation.type === "write-file") {
    const result = await writePlannedFile(projectRoot, operation);
    const receipt: FileWriteReceipt = result.receipt;

    return {
      reversible: true,
      rollback: result.changed
        ? () => rollbackFileWrite(projectRoot, receipt)
        : undefined,
    };
  }

  const commands = getInstallCommands(operation);

  for (const item of commands) {
    await commandExecutor(item.command, item.args, projectRoot);
  }

  return {
    reversible: false,
  };
}
