import { randomUUID } from "node:crypto";
import {
  constants,
} from "node:fs";
import {
  lstat,
  mkdir,
  open,
  rmdir,
  unlink,
} from "node:fs/promises";
import type { Stats } from "node:fs";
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

interface FileIdentity {
  dev: number;
  ino: number;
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

function getIdentity(stats: Stats): FileIdentity {
  return { dev: stats.dev, ino: stats.ino };
}

function sameIdentity(a: FileIdentity, b: FileIdentity): boolean {
  return a.dev === b.dev && a.ino === b.ino;
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (isErrno(error, "EPERM")) return true;
    if (isErrno(error, "ESRCH")) return false;

    // Em caso de dúvida, preservamos o lock.
    return true;
  }
}

function validateMetadata(value: unknown): LockMetadata {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    typeof value.token !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value.token,
    ) ||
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

async function assertDirectoryIdentity(
  path: string,
  expected: FileIdentity,
): Promise<void> {
  const stats = await lstat(path);

  if (
    stats.isSymbolicLink() ||
    !stats.isDirectory() ||
    !sameIdentity(getIdentity(stats), expected)
  ) {
    throw new Error("O diretório do lock foi alterado durante a operação.");
  }
}

/**
 * Lê owner.json sem seguir links simbólicos.
 *
 * A comparação entre lstat e fstat reduz a janela de substituição
 * entre a inspeção do caminho e a abertura do arquivo.
 */
async function readLockMetadata(
  ownerPath: string,
): Promise<{ metadata: LockMetadata; identity: FileIdentity }> {
  const before = await lstat(ownerPath);

  if (before.isSymbolicLink() || !before.isFile()) {
    throw new Error("O proprietário do lock não é um arquivo regular.");
  }

  const noFollow = constants.O_NOFOLLOW ?? 0;
  const handle = await open(ownerPath, constants.O_RDONLY | noFollow);

  try {
    const opened = await handle.stat();

    if (
      !opened.isFile() ||
      !sameIdentity(getIdentity(before), getIdentity(opened))
    ) {
      throw new Error("O arquivo proprietário do lock foi substituído.");
    }

    const content = await handle.readFile("utf8");

    let parsed: unknown;

    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error("Metadados do lock contêm JSON inválido.");
    }

    return {
      metadata: validateMetadata(parsed),
      identity: getIdentity(opened),
    };
  } finally {
    await handle.close();
  }
}

async function ensureMetadataDirectory(root: string): Promise<string> {
  const metadataDirectory = join(root, ".vl-stack");

  try {
    await mkdir(metadataDirectory, { mode: 0o700 });
  } catch (error) {
    if (!isErrno(error, "EEXIST")) throw error;
  }

  const info = await lstat(metadataDirectory);

  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error(
      `Diretório de metadados inseguro ou inválido: ${metadataDirectory}`,
    );
  }

  return metadataDirectory;
}

async function describeExistingLock(
  lockDirectory: string,
): Promise<string> {
  const ownerPath = join(lockDirectory, "owner.json");

  let metadata: LockMetadata;

  try {
    ({ metadata } = await readLockMetadata(ownerPath));
  } catch (error) {
    if (isErrno(error, "ENOENT")) {
      return (
        "Já existe um lock sem metadados válidos. " +
        "A recuperação deverá ser feita explicitamente."
      );
    }

    return (
      "Já existe um lock com metadados inválidos ou inseguros. " +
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

  let lockCreated = false;

  try {
    // mkdir é atômico: somente um processo consegue criar o diretório.
    await mkdir(lockDirectory, { mode: 0o700 });
    lockCreated = true;
  } catch (error) {
    if (!isErrno(error, "EEXIST")) throw error;

    const info = await lstat(lockDirectory);

    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw new Error("O destino do lock não é um diretório seguro.");
    }

    throw new Error(await describeExistingLock(lockDirectory));
  }

  const lockInfo = await lstat(lockDirectory);
  const lockIdentity = getIdentity(lockInfo);

  if (lockInfo.isSymbolicLink() || !lockInfo.isDirectory()) {
    throw new Error("Não foi possível validar o diretório recém-criado.");
  }

  const token = randomUUID();
  const acquiredAt = new Date().toISOString();

  const metadata: LockMetadata = {
    version: 1,
    token,
    pid: process.pid,
    acquiredAt,
  };

  let ownerIdentity: FileIdentity | undefined;

  try {
    await assertDirectoryIdentity(lockDirectory, lockIdentity);

    const file = await open(ownerPath, "wx", 0o600);

    try {
      const stats = await file.stat();

      if (!stats.isFile()) {
        throw new Error("O arquivo proprietário criado não é regular.");
      }

      ownerIdentity = getIdentity(stats);

      await file.writeFile(`${JSON.stringify(metadata, null, 2)}\n`, "utf8");
      await file.sync();
    } finally {
      await file.close();
    }

    await assertDirectoryIdentity(lockDirectory, lockIdentity);

    const saved = await readLockMetadata(ownerPath);

    if (
      saved.metadata.token !== token ||
      !ownerIdentity ||
      !sameIdentity(saved.identity, ownerIdentity)
    ) {
      throw new Error("Não foi possível confirmar a propriedade do lock.");
    }
  } catch (error) {
    // A limpeza só é tentada se o diretório ainda for o mesmo.
    if (lockCreated) {
      try {
        await assertDirectoryIdentity(lockDirectory, lockIdentity);

        if (ownerIdentity) {
          try {
            const current = await readLockMetadata(ownerPath);

            if (
              current.metadata.token === token &&
              sameIdentity(current.identity, ownerIdentity)
            ) {
              await unlink(ownerPath);
            }
          } catch (cleanupError) {
            if (!isErrno(cleanupError, "ENOENT")) throw cleanupError;
          }
        }

        await rmdir(lockDirectory);
      } catch {
        // Preserva o erro original e nunca remove um diretório substituído.
      }
    }

    throw error;
  }

  let released = false;

  return {
    projectRoot: root,
    token,
    pid: process.pid,
    acquiredAt,

    async release(): Promise<void> {
      if (released) return;

      await assertDirectoryIdentity(lockDirectory, lockIdentity);

      const current = await readLockMetadata(ownerPath);

      if (current.metadata.token !== token) {
        throw new Error(
          "O lock não pertence mais a esta execução. " +
            "A liberação foi interrompida.",
        );
      }

      if (!ownerIdentity || !sameIdentity(current.identity, ownerIdentity)) {
        throw new Error(
          "O arquivo proprietário foi substituído. " +
            "A liberação foi interrompida.",
        );
      }

      // Revalida a identidade antes das operações destrutivas.
      await assertDirectoryIdentity(lockDirectory, lockIdentity);

      const ownerAgain = await readLockMetadata(ownerPath);

      if (
        ownerAgain.metadata.token !== token ||
        !sameIdentity(ownerAgain.identity, ownerIdentity)
      ) {
        throw new Error(
          "A propriedade do lock mudou durante a liberação.",
        );
      }

      await unlink(ownerPath);

      // Se rmdir falhar, o diretório vazio permanece visível.
      // Uma nova execução não poderá adquirir o lock silenciosamente.
      await rmdir(lockDirectory);

      released = true;
    },
  };
}
