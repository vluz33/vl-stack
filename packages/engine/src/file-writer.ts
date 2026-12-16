import { createHash } from "node:crypto";
import { lstat, mkdir, open, readFile, rmdir, unlink } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

import type { WriteFileOperation } from "./types";

export interface FileWriteReceipt {
  path: string;
  created: boolean;
  contentHash: string;
  createdDirectories: string[];
}

export interface FileWriteResult {
  receipt: FileWriteReceipt;
  changed: boolean;
}

function hashContent(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function isErrno(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

function normalizePath(input: string): string {
  if (!input || input.includes("\0")) {
    throw new Error("Caminho de arquivo vazio ou inválido.");
  }

  const normalized = input.replace(/\\/g, "/");

  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`Caminho absoluto não permitido: ${input}`);
  }

  const segments = normalized.split("/").filter(Boolean);

  if (
    segments.length === 0 ||
    segments.some((segment) => segment === "." || segment === "..")
  ) {
    throw new Error(`Caminho relativo inseguro: ${input}`);
  }

  return segments.join("/");
}

async function assertDirectory(path: string): Promise<void> {
  const info = await lstat(path);

  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error(`Diretório inseguro ou inválido: ${path}`);
  }
}

async function ensureDirectories(
  projectRoot: string,
  relativeDirectory: string,
): Promise<string[]> {
  const created: string[] = [];

  if (!relativeDirectory || relativeDirectory === ".") {
    return created;
  }

  const segments = relativeDirectory.split(sep);
  let current = projectRoot;
  let currentRelative = "";

  for (const segment of segments) {
    current = join(current, segment);
    currentRelative = currentRelative
      ? join(currentRelative, segment)
      : segment;

    try {
      await assertDirectory(current);
    } catch (error) {
      if (!isErrno(error, "ENOENT")) {
        throw error;
      }

      try {
        await mkdir(current, { mode: 0o755 });
        created.push(currentRelative);
      } catch (mkdirError) {
        if (!isErrno(mkdirError, "EEXIST")) {
          throw mkdirError;
        }
      }

      await assertDirectory(current);
    }
  }

  return created;
}

async function readExistingFile(target: string): Promise<string | null> {
  try {
    const info = await lstat(target);

    if (info.isSymbolicLink() || !info.isFile()) {
      throw new Error(`Destino não é um arquivo regular: ${target}`);
    }

    return await readFile(target, "utf8");
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return null;
    }

    throw error;
  }
}

async function removeEmptyDirectories(
  projectRoot: string,
  directories: string[],
): Promise<void> {
  const errors: unknown[] = [];

  for (const directory of [...directories].reverse()) {
    try {
      await rmdir(join(projectRoot, directory));
    } catch (error) {
      if (
        isErrno(error, "ENOENT") ||
        isErrno(error, "ENOTEMPTY") ||
        isErrno(error, "EEXIST")
      ) {
        continue;
      }

      errors.push(
        new Error(`Não foi possível remover o diretório criado: ${directory}`, {
          cause: error,
        }),
      );
    }
  }

  if (errors.length > 0) {
    throw new AggregateError(
      errors,
      "Uma ou mais falhas ocorreram ao remover diretórios criados pela operação.",
    );
  }
}

export async function writePlannedFile(
  projectRoot: string,
  operation: WriteFileOperation,
): Promise<FileWriteResult> {
  const root = resolve(projectRoot);
  const rootInfo = await lstat(root);

  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new Error(`Raiz do projeto inválida ou insegura: ${root}`);
  }

  const normalizedPath = normalizePath(operation.path);
  const target = resolve(root, normalizedPath);
  const relativeTarget = relative(root, target);

  if (
    relativeTarget === ".." ||
    relativeTarget.startsWith(`..${sep}`) ||
    target === root
  ) {
    throw new Error(`Destino fora da raiz do projeto: ${operation.path}`);
  }

  const directory = dirname(target);
  const relativeDirectory = relative(root, directory);
  const createdDirectories = await ensureDirectories(root, relativeDirectory);
  const contentHash = hashContent(operation.content);

  let created = false;
  let handle: Awaited<ReturnType<typeof open>> | undefined;

  try {
    const existingContent = await readExistingFile(target);

    if (existingContent !== null) {
      if (existingContent !== operation.content) {
        throw new Error(
          `O arquivo já existe com conteúdo diferente: ${normalizedPath}`,
        );
      }

      return {
        changed: false,
        receipt: {
          path: normalizedPath,
          created: false,
          contentHash,
          createdDirectories: [],
        },
      };
    }

    try {
      // "wx" cria exclusivamente: nunca abre um arquivo existente.
      handle = await open(target, "wx", 0o644);
      created = true;
    } catch (error) {
      if (!isErrno(error, "EEXIST")) {
        throw error;
      }

      const concurrentContent = await readExistingFile(target);

      if (concurrentContent !== operation.content) {
        throw new Error(
          `O destino foi criado durante a operação: ${normalizedPath}`,
          { cause: error },
        );
      }
      await removeEmptyDirectories(root, createdDirectories);
      return {
        changed: false,
        receipt: {
          path: normalizedPath,
          created: false,
          contentHash,
          createdDirectories: [],
        },
      };
    }

    await handle.writeFile(operation.content, "utf8");
    await handle.sync();
    await handle.close();
    handle = undefined;

    return {
      changed: true,
      receipt: {
        path: normalizedPath,
        created: true,
        contentHash,
        createdDirectories,
      },
    };
  } catch (error) {
    const cleanupErrors: unknown[] = [];

    if (handle) {
      try {
        await handle.close();
      } catch (closeError) {
        cleanupErrors.push(
          new Error("Não foi possível fechar o arquivo parcialmente escrito.", {
            cause: closeError,
          }),
        );
      } finally {
        handle = undefined;
      }
    }

    if (created) {
      try {
        await unlink(target);
      } catch (unlinkError) {
        if (!isErrno(unlinkError, "ENOENT")) {
          cleanupErrors.push(
            new Error(
              "Não foi possível remover o arquivo parcialmente escrito.",
              {
                cause: unlinkError,
              },
            ),
          );
        }
      }
    }

    try {
      await removeEmptyDirectories(root, createdDirectories);
    } catch (directoryError) {
      cleanupErrors.push(directoryError);
    }

    if (cleanupErrors.length > 0) {
      throw new AggregateError(
        [error, ...cleanupErrors],
        "A operação de escrita falhou e a limpeza também encontrou erros.",
        { cause: error },
      );
    }

    throw error;
  } finally {
    if (handle) {
      await handle.close().catch(() => undefined);
    }
  }
}

export async function rollbackFileWrite(
  projectRoot: string,
  receipt: FileWriteReceipt,
): Promise<void> {
  if (!receipt.created) {
    return;
  }

  const root = resolve(projectRoot);
  const rootInfo = await lstat(root);

  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new Error(`Raiz do projeto inválida ou insegura: ${root}`);
  }

  const normalizedPath = normalizePath(receipt.path);
  const target = resolve(root, normalizedPath);
  const relativeTarget = relative(root, target);

  if (relativeTarget === ".." || relativeTarget.startsWith(`..${sep}`)) {
    throw new Error(`Recibo aponta para fora do projeto: ${receipt.path}`);
  }

  const currentContent = await readExistingFile(target);

  if (currentContent !== null) {
    if (hashContent(currentContent) !== receipt.contentHash) {
      throw new Error(
        `Rollback interrompido: o arquivo foi alterado após a criação: ${normalizedPath}`,
      );
    }

    await unlink(target);
  }

  for (const directory of [...receipt.createdDirectories].reverse()) {
    const normalizedDirectory = normalizePath(directory);
    const absoluteDirectory = resolve(root, normalizedDirectory);
    const relativeDirectory = relative(root, absoluteDirectory);

    if (
      relativeDirectory === ".." ||
      relativeDirectory.startsWith(`..${sep}`)
    ) {
      throw new Error(`Recibo contém diretório inseguro: ${directory}`);
    }

    try {
      await assertDirectory(absoluteDirectory);
      await rmdir(absoluteDirectory);
    } catch (error) {
      if (
        isErrno(error, "ENOENT") ||
        isErrno(error, "ENOTEMPTY") ||
        isErrno(error, "EEXIST")
      ) {
        continue;
      }

      throw error;
    }
  }
}
