import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  unlink,
} from "node:fs/promises";
import { join, resolve } from "node:path";

import type {
  ExecutionJournal,
  JournalOperationStatus,
  JournalStatus,
  OperationReceipt,
} from "./execution-journal";

const JOURNAL_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const JOURNAL_STATUSES = new Set<JournalStatus>([
  "pending",
  "running",
  "failed",
  "rolling-back",
  "completed",
  "rolled-back",
  "rollback-failed",
  "recovery-required",
]);

const OPERATION_STATUSES = new Set<JournalOperationStatus>([
  "pending",
  "running",
  "succeeded",
  "failed",
  "rolled-back",
  "rollback-failed",
  "skipped",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateReceipt(value: unknown, index: number): OperationReceipt {
  if (!isRecord(value)) {
    throw new Error(`Recibo inválido na operação ${index}.`);
  }

  if (value.kind === "file-write") {
    if (
      typeof value.path !== "string" ||
      value.path.length === 0 ||
      typeof value.created !== "boolean" ||
      typeof value.contentHash !== "string" ||
      !/^[a-f0-9]{64}$/i.test(value.contentHash) ||
      !Array.isArray(value.createdDirectories) ||
      !value.createdDirectories.every(
        (directory) => typeof directory === "string",
      )
    ) {
      throw new Error(`Recibo de escrita inválido na operação ${index}.`);
    }

    return value as unknown as OperationReceipt;
  }

  if (value.kind === "install-dependencies") {
    if (
      !Number.isInteger(value.commandsCompleted) ||
      (value.commandsCompleted as number) < 0 ||
      value.reversible !== false
    ) {
      throw new Error(`Recibo de instalação inválido na operação ${index}.`);
    }

    return value as unknown as OperationReceipt;
  }

  throw new Error(`Tipo de recibo desconhecido na operação ${index}.`);
}

function validateJournal(
  value: unknown,
  expectedId?: string,
): ExecutionJournal {
  if (!isRecord(value)) {
    throw new Error("Diário inválido: conteúdo não é um objeto.");
  }

  if (value.journalVersion !== 2) {
    throw new Error("Versão do Execution Journal não suportada. Esperada: 2.");
  }

  if (
    typeof value.id !== "string" ||
    !JOURNAL_ID_PATTERN.test(value.id) ||
    (expectedId !== undefined && value.id !== expectedId)
  ) {
    throw new Error("ID do Execution Journal inválido ou incompatível.");
  }

  if (typeof value.projectRoot !== "string" || value.projectRoot.length === 0) {
    throw new Error("Raiz do projeto inválida no Execution Journal.");
  }

  if (
    typeof value.status !== "string" ||
    !JOURNAL_STATUSES.has(value.status as JournalStatus)
  ) {
    throw new Error("Estado do Execution Journal inválido.");
  }

  if (
    typeof value.createdAt !== "string" ||
    Number.isNaN(Date.parse(value.createdAt)) ||
    typeof value.updatedAt !== "string" ||
    Number.isNaN(Date.parse(value.updatedAt))
  ) {
    throw new Error("Datas inválidas no Execution Journal.");
  }

  if (
    value.recoveryReason !== undefined &&
    (typeof value.recoveryReason !== "string" ||
      value.recoveryReason.trim().length === 0)
  ) {
    throw new Error("Motivo de recuperação inválido no Execution Journal.");
  }

  if (
    value.executionError !== undefined &&
    (typeof value.executionError !== "string" ||
      value.executionError.trim().length === 0)
  ) {
    throw new Error("Erro de execução inválido no Execution Journal.");
  }

  if (
    value.status === "recovery-required" &&
    typeof value.recoveryReason !== "string"
  ) {
    throw new Error(
      "Diário com recuperação pendente precisa informar o motivo.",
    );
  }

  if (!Array.isArray(value.operations)) {
    throw new Error("Lista de operações inválida no Execution Journal.");
  }

  for (let index = 0; index < value.operations.length; index += 1) {
    const operation = value.operations[index];

    if (!isRecord(operation)) {
      throw new Error(`Operação ${index} inválida no Execution Journal.`);
    }

    if (
      operation.index !== index ||
      operation.id !== `operation-${String(index + 1).padStart(4, "0")}` ||
      !isRecord(operation.operation) ||
      typeof operation.operation.type !== "string" ||
      typeof operation.status !== "string" ||
      !OPERATION_STATUSES.has(operation.status as JournalOperationStatus)
    ) {
      throw new Error(`Estrutura inválida na operação ${index}.`);
    }

    if (operation.receipt !== undefined) {
      validateReceipt(operation.receipt, index);
    }
  }

  return value as unknown as ExecutionJournal;
}

async function ensureSafeDirectory(path: string): Promise<void> {
  try {
    await mkdir(path);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;

    if (code !== "EEXIST") {
      throw error;
    }
  }

  const stats = await lstat(path);

  if (stats.isSymbolicLink() || !stats.isDirectory()) {
    throw new Error(`Diretório de persistência inseguro ou inválido: ${path}`);
  }
}

async function getJournalDirectory(projectRoot: string): Promise<string> {
  const root = resolve(projectRoot);
  const rootStats = await lstat(root);

  if (rootStats.isSymbolicLink() || !rootStats.isDirectory()) {
    throw new Error("A raiz do projeto não é um diretório válido.");
  }

  const metadataDirectory = join(root, ".vl-stack");
  const executionsDirectory = join(metadataDirectory, "executions");

  await ensureSafeDirectory(metadataDirectory);
  await ensureSafeDirectory(executionsDirectory);

  return executionsDirectory;
}

function validateId(id: string): void {
  if (!JOURNAL_ID_PATTERN.test(id)) {
    throw new Error("ID de execução inválido.");
  }
}

export async function saveExecutionJournal(
  journal: ExecutionJournal,
): Promise<void> {
  validateJournal(journal);

  const directory = await getJournalDirectory(journal.projectRoot);
  const targetPath = join(directory, `${journal.id}.json`);
  const temporaryPath = join(directory, `${journal.id}.${randomUUID()}.tmp`);

  try {
    try {
      const existing = await lstat(targetPath);

      if (existing.isSymbolicLink() || !existing.isFile()) {
        throw new Error("O destino do diário não é um arquivo regular.");
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }

    const file = await open(temporaryPath, "wx", 0o600);

    try {
      await file.writeFile(`${JSON.stringify(journal, null, 2)}\n`, "utf8");
      await file.sync();
    } finally {
      await file.close();
    }

    await rename(temporaryPath, targetPath);
  } finally {
    await unlink(temporaryPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") {
        throw error;
      }
    });
  }
}

export async function loadExecutionJournal(
  projectRoot: string,
  id: string,
): Promise<ExecutionJournal | null> {
  validateId(id);

  const directory = await getJournalDirectory(projectRoot);
  const filePath = join(directory, `${id}.json`);

  let stats;

  try {
    stats = await lstat(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }

    throw error;
  }

  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw new Error("O diário solicitado não é um arquivo regular.");
  }

  const content = await readFile(filePath, "utf8");

  let parsed: unknown;

  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("O arquivo do Execution Journal contém JSON inválido.");
  }

  return validateJournal(parsed, id);
}

export async function listExecutionJournals(
  projectRoot: string,
): Promise<ExecutionJournal[]> {
  const directory = await getJournalDirectory(projectRoot);
  const entries = await readdir(directory, { withFileTypes: true });

  const journalIds = entries
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith(".json") &&
        JOURNAL_ID_PATTERN.test(entry.name.slice(0, -5)),
    )
    .map((entry) => entry.name.slice(0, -5));

  const journals = await Promise.all(
    journalIds.map((id) => loadExecutionJournal(projectRoot, id)),
  );

  return journals
    .filter((journal): journal is ExecutionJournal => journal !== null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
