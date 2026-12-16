import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { acquireProjectExecutionLock } from "./project-lock.js";

describe("Project Lock hardening", () => {
  let temporaryDirectory: string;
  let projectRoot: string;

  beforeEach(async () => {
    temporaryDirectory = await mkdtemp(
      join(tmpdir(), "vl-stack-project-lock-"),
    );

    projectRoot = join(temporaryDirectory, "project");

    await mkdir(projectRoot);
  });

  afterEach(async () => {
    await rm(temporaryDirectory, { recursive: true, force: true });
  });

  async function createExistingLock(): Promise<string> {
    const lockDirectory = join(
      projectRoot,
      ".vl-stack",
      "execution.lock",
    );

    await mkdir(lockDirectory, { recursive: true, mode: 0o700 });

    return lockDirectory;
  }

  function validMetadata(token = randomUUID()) {
    return {
      version: 1,
      token,
      pid: process.pid,
      acquiredAt: new Date().toISOString(),
    };
  }

  it("rejects a symbolic link as owner.json", async () => {
    const lockDirectory = await createExistingLock();
    const ownerPath = join(lockDirectory, "owner.json");
    const externalFile = join(temporaryDirectory, "external.json");

    await writeFile(
      externalFile,
      JSON.stringify(validMetadata()),
    );

    await symlink(externalFile, ownerPath);

    await expect(
      acquireProjectExecutionLock(projectRoot),
    ).rejects.toThrow(/metadados inválidos ou inseguros/i);

    const externalContent = await readFile(externalFile, "utf8");

    expect(JSON.parse(externalContent)).toMatchObject({
      version: 1,
    });

    expect((await lstat(ownerPath)).isSymbolicLink()).toBe(true);
  });

  it("rejects invalid JSON in owner.json", async () => {
    const lockDirectory = await createExistingLock();

    await writeFile(
      join(lockDirectory, "owner.json"),
      "{ invalid json",
    );

    await expect(
      acquireProjectExecutionLock(projectRoot),
    ).rejects.toThrow(/metadados inválidos ou inseguros/i);
  });

  it("rejects invalid lock metadata", async () => {
    const lockDirectory = await createExistingLock();

    await writeFile(
      join(lockDirectory, "owner.json"),
      JSON.stringify({
        version: 1,
        token: "invalid-token",
        pid: process.pid,
        acquiredAt: new Date().toISOString(),
      }),
    );

    await expect(
      acquireProjectExecutionLock(projectRoot),
    ).rejects.toThrow(/metadados inválidos ou inseguros/i);
  });

  it("does not release a lock whose token was changed", async () => {
    const lock = await acquireProjectExecutionLock(projectRoot);

    const ownerPath = join(
      projectRoot,
      ".vl-stack",
      "execution.lock",
      "owner.json",
    );

    const metadata = validMetadata();

    await writeFile(ownerPath, JSON.stringify(metadata));

    await expect(lock.release()).rejects.toThrow(
      /não pertence mais a esta execução/i,
    );

    expect(
      await readFile(ownerPath, "utf8"),
    ).toBe(JSON.stringify(metadata));

    await expect(
      acquireProjectExecutionLock(projectRoot),
    ).rejects.toThrow();
  });

  it("detects replacement of owner.json even with the same token", async () => {
    const lock = await acquireProjectExecutionLock(projectRoot);

    const ownerPath = join(
      projectRoot,
      ".vl-stack",
      "execution.lock",
      "owner.json",
    );

    const original = JSON.parse(
      await readFile(ownerPath, "utf8"),
    );

    await unlink(ownerPath);
    await writeFile(ownerPath, JSON.stringify(original));

    await expect(lock.release()).rejects.toThrow(
      /arquivo proprietário foi substituído/i,
    );

    expect(
      await readFile(ownerPath, "utf8"),
    ).toBe(JSON.stringify(original));
  });

  it("does not release a lock whose owner.json became a symlink", async () => {
    const lock = await acquireProjectExecutionLock(projectRoot);

    const lockDirectory = join(
      projectRoot,
      ".vl-stack",
      "execution.lock",
    );

    const ownerPath = join(lockDirectory, "owner.json");
    const externalFile = join(temporaryDirectory, "external.json");

    const original = await readFile(ownerPath, "utf8");

    await writeFile(externalFile, original);
    await unlink(ownerPath);
    await symlink(externalFile, ownerPath);

    await expect(lock.release()).rejects.toThrow(
      /proprietário do lock não é um arquivo regular/i,
    );

    expect((await lstat(ownerPath)).isSymbolicLink()).toBe(true);
    expect(await readFile(externalFile, "utf8")).toBe(original);
  });

  it("keeps release idempotent", async () => {
    const lock = await acquireProjectExecutionLock(projectRoot);

    await lock.release();

    await expect(lock.release()).resolves.toBeUndefined();

    await expect(
      lstat(
        join(
          projectRoot,
          ".vl-stack",
          "execution.lock",
        ),
      ),
    ).rejects.toThrow();
  });

  it("does not automatically remove an abandoned lock", async () => {
    const lockDirectory = await createExistingLock();

    await writeFile(
      join(lockDirectory, "owner.json"),
      JSON.stringify({
        ...validMetadata(),
        pid: 2147483647,
      }),
    );

    await expect(
      acquireProjectExecutionLock(projectRoot),
    ).rejects.toThrow(/abandonado/i);

    expect(
      await lstat(lockDirectory),
    ).toBeDefined();
  });
});
