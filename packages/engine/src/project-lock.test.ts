import { afterEach, describe, expect, it } from "vitest";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { acquireProjectExecutionLock } from "./project-lock";

const temporaryDirectories: string[] = [];

async function createProject(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "vl-stack-lock-"));
  temporaryDirectories.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("Project Execution Lock", () => {
  it("adquire e libera um lock", async () => {
    const root = await createProject();

    const lock = await acquireProjectExecutionLock(root);

    const owner = JSON.parse(
      await readFile(
        join(root, ".vl-stack", "execution.lock", "owner.json"),
        "utf8",
      ),
    );

    expect(owner.pid).toBe(process.pid);
    expect(owner.token).toBe(lock.token);

    await lock.release();

    await expect(
      lstat(join(root, ".vl-stack", "execution.lock")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("impede duas aquisições simultâneas", async () => {
    const root = await createProject();

    const first = await acquireProjectExecutionLock(root);

    await expect(acquireProjectExecutionLock(root)).rejects.toThrow(
      /bloqueado pelo processo/,
    );

    await first.release();
  });

  it("permite nova aquisição depois da liberação", async () => {
    const root = await createProject();

    const first = await acquireProjectExecutionLock(root);
    await first.release();

    const second = await acquireProjectExecutionLock(root);

    expect(second.token).not.toBe(first.token);

    await second.release();
  });

  it("não permite liberar duas vezes com efeitos colaterais", async () => {
    const root = await createProject();

    const lock = await acquireProjectExecutionLock(root);

    await lock.release();
    await expect(lock.release()).resolves.toBeUndefined();
  });

  it("não remove um lock abandonado automaticamente", async () => {
    const root = await createProject();

    const metadataDirectory = join(root, ".vl-stack");
    const lockDirectory = join(metadataDirectory, "execution.lock");

    await mkdir(lockDirectory, { recursive: true });

    await writeFile(
      join(lockDirectory, "owner.json"),
      JSON.stringify({
        version: 1,
        token: "123e4567-e89b-42d3-a456-426614174000",
        pid: 2147483647,
        acquiredAt: "2026-12-15T12:00:00.000Z",
      }),
    );

    await expect(acquireProjectExecutionLock(root)).rejects.toThrow(
      /lock abandonado/,
    );

    await expect(lstat(lockDirectory)).resolves.toBeTruthy();
  });

  it("rejeita um diretório de metadados simbólico", async () => {
    const root = await createProject();
    const metadataDirectory = join(root, ".vl-stack");

    await rm(metadataDirectory, { recursive: true, force: true });

    const external = await mkdtemp(join(tmpdir(), "vl-stack-lock-outside-"));
    temporaryDirectories.push(external);

    const { symlink } = await import("node:fs/promises");

    await symlink(external, metadataDirectory);

    await expect(acquireProjectExecutionLock(root)).rejects.toThrow(
      /inseguro ou inválido/,
    );
  });
});
