import { randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, rmdir, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";

interface LockMetadata {
  version: 1;
  token: string;
  pid: number;
  acquiredAt: string;
}

export interface ProjectLock {
  projectRoot: string;
  token: string;
  pid: number;
  acquiredAt: string;
  release: () => Promise<void>;
}

function isErrno(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (isErrno(error, "EPERM")) {
      return true;
    }

    if (isErrno(error, "ESRCH")) {
      return false;
    }

    // Em caso de dúvida, preservamos o lock.
    return true;
  }
}

function validateMetadata(value: unknown): LockMetadata {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    typeof value.token !== "string" ||
    !/^[0-9a-f-]{36}$/i.test(value.token) ||
    typeof value.pid !== "number" ||
    !Number.isSafeInteger(value.pid) ||
    value.pid <= 0 ||
    typeof value.acquiredAt !== "string" ||
    Number.isNaN(Date.parse(value.acquiredAt))
  ) {
    throw new Error("Metadados do lock inválidos ou incompletos.");
  }

  return value as unknown as LockMetadata;
}

async function ensureMetadataDirectory(root: string): Promise<string> {
  const metadataDirectory = join(root, ".vl-stack");

  try {
    await mkdir(metadataDirectory, { mode: 0o700 });
  } catch (error) {
    if (!isErrno(error, "EEXIST")) {
      throw error;
    }
  }

  const info = await lstat(metadataDirectory);

  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error(
      `Diretório de metadados inseguro ou inválido: ${metadataDirectory}`,
    );
  }

  return metadataDirectory;
}

async function describeExistingLock(lockDirectory: string): Promise<string> {
  const ownerPath = join(lockDirectory, "owner.json");

  let content: string;

  try {
    content = await readFile(ownerPath, "utf8");
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return (
        "Já existe um lock sem metadados válidos. " +
        "A recuperação deverá ser feita explicitamente."
      );
    }

    throw error;
  }

  let metadata: LockMetadata;

  try {
    metadata = validateMetadata(JSON.parse(content) as unknown);
  } catch {
    return (
      "Já existe um lock com metadados inválidos. " +
      "A recuperação deverá ser feita explicitamente."
    );
  }

  if (isProcessAlive(metadata.pid)) {
    return (
      `O projeto já está bloqueado pelo processo ${metadata.pid}, ` +
      `desde ${metadata.acquiredAt}.`
    );
  }

  return (
    `Foi encontrado um lock abandonado do processo ${metadata.pid}, ` +
    `criado em ${metadata.acquiredAt}. ` +
    "A recuperação deverá ser feita explicitamente."
  );
}

export async function acquireProjectExecutionLock(
  projectRoot: string,
): Promise<ProjectLock> {
  const root = resolve(projectRoot);
  const rootInfo = await lstat(root);

  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new Error(`Raiz do projeto inválida ou insegura: ${root}`);
  }

  const metadataDirectory = await ensureMetadataDirectory(root);
  const lockDirectory = join(metadataDirectory, "execution.lock");
  const ownerPath = join(lockDirectory, "owner.json");

  try {
    // A criação atômica do diretório garante exclusão mútua.
    await mkdir(lockDirectory, { mode: 0o700 });
  } catch (error) {
    if (!isErrno(error, "EEXIST")) {
      throw error;
    }

    const info = await lstat(lockDirectory);

    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new Error("O destino do lock não é um diretório seguro.");
    }

    throw new Error(await describeExistingLock(lockDirectory));
  }

  const token = randomUUID();
  const acquiredAt = new Date().toISOString();

  const metadata: LockMetadata = {
    version: 1,
    token,
    pid: process.pid,
    acquiredAt,
  };

  let ownerCreated = false;

  try {
    const file = await open(ownerPath, "wx", 0o600);
    ownerCreated = true;

    try {
      await file.writeFile(`${JSON.stringify(metadata, null, 2)}\n`, "utf8");
      await file.sync();
    } finally {
      await file.close();
    }
  } catch (error) {
    if (ownerCreated) {
      await unlink(ownerPath).catch(() => undefined);
    }

    await rmdir(lockDirectory).catch(() => undefined);
    throw error;
  }

  let released = false;

  return {
    projectRoot: root,
    token,
    pid: process.pid,
    acquiredAt,

    async release(): Promise<void> {
      if (released) {
        return;
      }

      const currentRootInfo = await lstat(root);

      if (currentRootInfo.isSymbolicLink() || !currentRootInfo.isDirectory()) {
        throw new Error("A raiz do projeto mudou durante a execução.");
      }

      const currentMetadata = validateMetadata(
        JSON.parse(await readFile(ownerPath, "utf8")) as unknown,
      );

      if (currentMetadata.token !== token) {
        throw new Error(
          "O lock não pertence mais a esta execução. " +
            "A liberação foi interrompida.",
        );
      }

      // O diretório permanece presente até a remoção do proprietário.
      // Assim, outra execução não consegue adquiri-lo neste intervalo.
      await unlink(ownerPath);
      await rmdir(lockDirectory);

      released = true;
    },
  };
}
