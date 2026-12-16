import { afterEach, describe, expect, it } from "vitest";
import * as nodeFs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createExecutionJournal,
  transitionExecutionJournal,
} from "./execution-journal";
import {
  loadExecutionJournal,
  saveExecutionJournal,
} from "./journal-store";
import type { JournalStoreFileSystem } from "./journal-store";
import type { ExecutionPlan } from "./types";

const temporaryDirectories: string[] = [];

async function createProject(): Promise<string> {
  const root = await nodeFs.mkdtemp(join(tmpdir(), "vl-journal-hardening-"));
  temporaryDirectories.push(root);
  return root;
}

function createPlan(root: string, name = "journal-hardening"): ExecutionPlan {
  return {
    planVersion: 1,
    project: {
      name,
      scope: "@test",
      root,
      packageManager: "pnpm",
    },
    selectedComponents: [],
    resolvedComponents: [],
    operations: [],
  };
}

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;

  const promise = new Promise<T>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

function createFileSystem(
  overrides: Partial<JournalStoreFileSystem> = {},
): JournalStoreFileSystem {
  return {
    lstat: nodeFs.lstat,
    mkdir: nodeFs.mkdir,
    open: async (path, flags, mode) =>
      nodeFs.open(path, flags, mode),
    rename: nodeFs.rename,
    unlink: nodeFs.unlink,
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) =>
        nodeFs.rm(directory, { recursive: true, force: true }),
      ),
  );
});

describe("Execution Journal Store - hardening", () => {
  it("serializa gravações simultâneas do mesmo ID", async () => {
    const root = await createProject();

    const original = createExecutionJournal(createPlan(root));
    const updated = transitionExecutionJournal(original, {
      type: "start",
    });

    const firstWriteStarted = deferred();
    const releaseFirstWrite = deferred();

    let openedTemporaryFiles = 0;

    const fs = createFileSystem({
      open: async (path, flags, mode) => {
        const handle = await nodeFs.open(path, flags, mode);

        if (flags === "wx" && path.includes(original.id)) {
          openedTemporaryFiles += 1;

          if (openedTemporaryFiles === 1) {
            return {
              writeFile: async (data, encoding) => {
                firstWriteStarted.resolve();
                await releaseFirstWrite.promise;
                await handle.writeFile(data, encoding);
              },
              sync: () => handle.sync(),
              close: () => handle.close(),
            };
          }
        }

        return handle;
      },
    });

    const firstSave = saveExecutionJournal(original, fs);

    await firstWriteStarted.promise;

    const secondSave = saveExecutionJournal(updated, fs);

    // A segunda gravação deve aguardar a primeira.
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(openedTemporaryFiles).toBe(1);

    releaseFirstWrite.resolve();

    await Promise.all([firstSave, secondSave]);

    expect(openedTemporaryFiles).toBe(2);

    const loaded = await loadExecutionJournal(root, original.id);

    expect(loaded?.status).toBe("running");
  });

  it("permite gravações simultâneas de IDs diferentes", async () => {
    const root = await createProject();

    const first = createExecutionJournal(
      createPlan(root, "first-journal"),
    );

    const second = createExecutionJournal(
      createPlan(root, "second-journal"),
    );

    const firstWriteStarted = deferred();
    const releaseFirstWrite = deferred();

    const fs = createFileSystem({
      open: async (path, flags, mode) => {
        const handle = await nodeFs.open(path, flags, mode);

        if (flags === "wx" && path.includes(first.id)) {
          return {
            writeFile: async (data, encoding) => {
              firstWriteStarted.resolve();
              await releaseFirstWrite.promise;
              await handle.writeFile(data, encoding);
            },
            sync: () => handle.sync(),
            close: () => handle.close(),
          };
        }

        return handle;
      },
    });

    const firstSave = saveExecutionJournal(first, fs);

    await firstWriteStarted.promise;

    let secondCompleted = false;

    const secondSave = saveExecutionJournal(second, fs).then(() => {
      secondCompleted = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(secondCompleted).toBe(true);

    releaseFirstWrite.resolve();

    await Promise.all([firstSave, secondSave]);

    expect(
      await loadExecutionJournal(root, first.id),
    ).not.toBeNull();

    expect(
      await loadExecutionJournal(root, second.id),
    ).not.toBeNull();
  });

  it("rejeita um diário cujo caminho seja um link simbólico", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    const directory = join(root, ".vl-stack", "executions");
    const externalFile = join(root, "external.json");

    await nodeFs.mkdir(directory, { recursive: true });
    await nodeFs.writeFile(externalFile, "{}");
    await nodeFs.symlink(
      externalFile,
      join(directory, `${journal.id}.json`),
    );

    await expect(
      loadExecutionJournal(root, journal.id),
    ).rejects.toThrow(/arquivo regular/i);

    expect(
      await nodeFs.readFile(externalFile, "utf8"),
    ).toBe("{}");
  });

  it("rejeita um diretório no lugar do arquivo do diário", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    const directory = join(root, ".vl-stack", "executions");

    await nodeFs.mkdir(
      join(directory, `${journal.id}.json`),
      { recursive: true },
    );

    await expect(
      loadExecutionJournal(root, journal.id),
    ).rejects.toThrow(/arquivo regular/i);
  });
});
