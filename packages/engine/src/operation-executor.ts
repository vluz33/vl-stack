import { spawn } from "node:child_process";
import { join } from "node:path";

import {
  rollbackFileWrite,
  writePlannedFile,
  type FileWriteReceipt,
} from "./file-writer";
import type {
  InstallDependenciesReceipt,
  OperationReceipt,
} from "./execution-journal";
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
  receipt: OperationReceipt;
  rollback?: () => Promise<void>;
  reversible: boolean;
}

export class CommandExecutionError extends Error {
  constructor(
    message: string,
    public readonly command: string,
    public readonly args: string[],
    public readonly cwd: string,
    public readonly exitCode: number | null,
    public readonly signal: NodeJS.Signals | null,
    public readonly stdout: string,
    public readonly stderr: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "CommandExecutionError";
  }
}

export class OperationExecutionError extends Error {
  constructor(
    message: string,
    public readonly receipt: OperationReceipt,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "OperationExecutionError";
  }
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
    let settled = false;

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });

    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.once("error", (cause) => {
      if (settled) return;
      settled = true;

      reject(
        new CommandExecutionError(
          [
            `Não foi possível executar ${command}.`,
            `Diretório: ${cwd}`,
            `Argumentos: ${args.join(" ")}`,
            cause.message,
          ].join("\\n"),
          command,
          args,
          cwd,
          null,
          null,
          stdout,
          stderr,
          { cause },
        ),
      );
    });

    child.once("close", (code, signal) => {
      if (settled) return;
      settled = true;

      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }

      reject(
        new CommandExecutionError(
          [
            `Comando ${command} terminou sem sucesso.`,
            `Diretório: ${cwd}`,
            `Argumentos: ${args.join(" ")}`,
            `Código de saída: ${String(code)}.`,
            signal ? `Sinal: ${signal}.` : "",
            stdout.trim() ? `stdout:\\n${stdout.trim()}` : "",
            stderr.trim() ? `stderr:\\n${stderr.trim()}` : "",
          ]
            .filter(Boolean)
            .join("\\n"),
          command,
          args,
          cwd,
          code,
          signal,
          stdout,
          stderr,
        ),
      );
    });
  });

function getInstallCommand(
  manager: Extract<PlanOperation, { type: "install-dependencies" }>["packageManager"],
): { command: string; args: string[] } {
  switch (manager) {
    case "pnpm":
      return { command: "pnpm", args: ["install"] };
    case "npm":
      return { command: "npm", args: ["install"] };
    case "yarn":
      return { command: "yarn", args: ["install"] };
    case "bun":
      return { command: "bun", args: ["install"] };
  }
}

function createInstallReceipt(
  commandsCompleted: number,
): InstallDependenciesReceipt {
  return {
    kind: "install-dependencies",
    commandsCompleted,
    reversible: false,
  };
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
      receipt: {
        kind: "file-write",
        ...receipt,
      },
      reversible: true,
      rollback: result.changed
        ? () => rollbackFileWrite(projectRoot, receipt)
        : undefined,
    };
  }

  if (
    Object.keys(operation.dependencies).length === 0 &&
    Object.keys(operation.devDependencies).length === 0
  ) {
    return {
      receipt: createInstallReceipt(0),
      reversible: false,
    };
  }

  const command = getInstallCommand(operation.packageManager);
  const targets = operation.installTargets?.length
    ? operation.installTargets
    : ["."];

  let commandsCompleted = 0;

  for (const target of targets) {
    const cwd = target === "." ? projectRoot : join(projectRoot, target);

    try {
      await commandExecutor(command.command, command.args, cwd);
      commandsCompleted += 1;
    } catch (error) {
      const receipt = createInstallReceipt(commandsCompleted);
      const message = error instanceof Error ? error.message : String(error);

      throw new OperationExecutionError(
        `Falha durante a instalação após ${commandsCompleted} comando(s) concluído(s): ${message}`,
        receipt,
        { cause: error },
      );
    }
  }

  return {
    receipt: createInstallReceipt(commandsCompleted),
    reversible: false,
  };
}
