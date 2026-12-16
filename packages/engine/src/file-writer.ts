import { createHash } from "node:crypto";
import {
  lstat,
  mkdir,
  open,
  readFile,
  rmdir,
  unlink,
  type FileHandle,
} from "node:fs/promises";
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

export interface FileWriterFileSystem {
  lstat: typeof lstat;
  mkdir: typeof mkdir;
  open: typeof open;
  readFile: typeof readFile;
  rmdir: typeof rmdir;
  unlink: typeof unlink;
}

const defaultFileSystem: FileWriterFileSystem = {
  lstat,
  mkdir,
  open,
  readFile,
  rmdir,
  unlink,
};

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

async function assertDirectory(
  path: string,
  fs: FileWriterFileSystem,
): Promise<void> {
  const info = await fs.lstat(path);

  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error(`Diretório inseguro ou inválido: ${path}`);
  }
}

async function ensureDirectories(
  projectRoot: string,
  relativeDirectory: string,
  created: string[],
  fs: FileWriterFileSystem,
): Promise<void> {
  if (!relativeDirectory || relativeDirectory === ".") {
    return;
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
      await assertDirectory(current, fs);
    } catch (error) {
      if (!isErrno(error, "ENOENT")) {
        throw error;
      }

      try {
        await fs.mkdir(current, { mode: 0o755 });
        created.push(currentRelative);
      } catch (mkdirError) {
        if (!isErrno(mkdirError, "EEXIST")) {
          throw mkdirError;
        }
      }

      await assertDirectory(current, fs);
    }
  }
}

async function readExistingFile(
  target: string,
  fs: FileWriterFileSystem,
): Promise<string | null> {
  try {
    const info = await fs.lstat(target);

    if (info.isSymbolicLink() || !info.isFile()) {
      throw new Error(`Destino não é um arquivo regular: ${target}`);
    }

    return await fs.readFile(target, "utf8");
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
  fs: FileWriterFileSystem,
): Promise<void> {
  const errors: unknown[] = [];

  for (const directory of [...directories].reverse()) {
    try {
      const target = resolve(projectRoot, directory);
      const relativeTarget = relative(projectRoot, target);

      if (relativeTarget === ".." || relativeTarget.startsWith(`..${sep}`)) {
        throw new Error(`Diretório inseguro: ${directory}`);
      }

      await assertDirectory(target, fs);
      await fs.rmdir(target);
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

async function closeHandle(
  handle: FileHandle | undefined,
  errors: unknown[],
): Promise<void> {
  if (!handle) {
    return;
  }

  try {
    await handle.close();
  } catch (error) {
    errors.push(
      new Error("Não foi possível fechar o arquivo.", { cause: error }),
    );
  }
}

export async function writePlannedFile(
  projectRoot: string,
  operation: WriteFileOperation,
  fs: FileWriterFileSystem = defaultFileSystem,
): Promise<FileWriteResult> {
  const root = resolve(projectRoot);
  const rootInfo = await fs.lstat(root);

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

  const createdDirectories: string[] = [];
  const contentHash = hashContent(operation.content);

  let created = false;
  let handle: FileHandle | undefined;

  try {
    await ensureDirectories(
      root,
      relative(root, dirname(target)),
      createdDirectories,
      fs,
    );

    const existingContent = await readExistingFile(target, fs);

    if (existingContent !== null) {
      if (existingContent !== operation.content) {
        throw new Error(
          `O arquivo já existe com conteúdo diferente: ${normalizedPath}`,
        );
      }

      await removeEmptyDirectories(root, createdDirectories, fs);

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
      handle = await fs.open(target, "wx", 0o644);
      created = true;
    } catch (error) {
      if (!isErrno(error, "EEXIST")) {
        throw error;
      }

      const concurrentContent = await readExistingFile(target, fs);

      if (concurrentContent !== operation.content) {
        throw new Error(
          `O destino foi criado durante a operação: ${normalizedPath}`,
          { cause: error },
        );
      }

      await removeEmptyDirectories(root, createdDirectories, fs);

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
        createdDirectories: [...createdDirectories],
      },
    };
  } catch (error) {
    const cleanupErrors: unknown[] = [];

    await closeHandle(handle, cleanupErrors);
    handle = undefined;

    if (created) {
      try {
        await fs.unlink(target);
      } catch (unlinkError) {
        if (!isErrno(unlinkError, "ENOENT")) {
          cleanupErrors.push(
            new Error(
              "Não foi possível remover o arquivo parcialmente escrito.",
              { cause: unlinkError },
            ),
          );
        }
      }
    }

    try {
      await removeEmptyDirectories(root, createdDirectories, fs);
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
  }
}

export async function rollbackFileWrite(
  projectRoot: string,
  receipt: FileWriteReceipt,
  fs: FileWriterFileSystem = defaultFileSystem,
): Promise<void> {
  if (!receipt.created) {
    return;
  }

  const root = resolve(projectRoot);
  const rootInfo = await fs.lstat(root);

  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new Error(`Raiz do projeto inválida ou insegura: ${root}`);
  }

  const normalizedPath = normalizePath(receipt.path);
  const target = resolve(root, normalizedPath);
  const relativeTarget = relative(root, target);

  if (relativeTarget === ".." || relativeTarget.startsWith(`..${sep}`)) {
    throw new Error(`Recibo aponta para fora do projeto: ${receipt.path}`);
  }

  const currentContent = await readExistingFile(target, fs);

  if (currentContent !== null) {
    const before = await fs.lstat(target);

    if (before.isSymbolicLink() || !before.isFile()) {
      throw new Error(`Destino inseguro durante rollback: ${normalizedPath}`);
    }

    if (hashContent(currentContent) !== receipt.contentHash) {
      throw new Error(
        `Rollback interrompido: o arquivo foi alterado após a criação: ${normalizedPath}`,
      );
    }

    const immediatelyBeforeUnlink = await fs.lstat(target);

    if (
      immediatelyBeforeUnlink.isSymbolicLink() ||
      !immediatelyBeforeUnlink.isFile() ||
      immediatelyBeforeUnlink.dev !== before.dev ||
      immediatelyBeforeUnlink.ino !== before.ino
    ) {
      throw new Error(
        `Rollback interrompido: o destino foi substituído durante a operação: ${normalizedPath}`,
      );
    }

    await fs.unlink(target);
  }

  await removeEmptyDirectories(root, receipt.createdDirectories, fs);
}
