import { afterEach, describe, expect, it } from "vitest";
import * as nodeFs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createExecutionJournal } from "./execution-journal";
import {
  JournalPersistenceError,
  saveExecutionJournal,
} from "./journal-store";
import type { JournalStoreFileSystem } from "./journal-store";
import type { ExecutionPlan } from "./types";

const temporaryDirectories: string[] = [];

async function createProject(): Promise<string> {
  const root = await nodeFs.mkdtemp(join(tmpdir(), "vl-journal-faults-"));
  temporaryDirectories.push(root);
  return root;
}

function createPlan(root: string): ExecutionPlan {
  return {
    planVersion: 1,
    project: {
      name: "journal-fault-test",
      scope: "@test",
      root,
      packageManager: "pnpm",
    },
    selectedComponents: [],
    resolvedComponents: [],
    operations: [],
  };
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

async function captureFailure(
  action: () => Promise<void>,
): Promise<JournalPersistenceError> {
  try {
    await action();
  } catch (error) {
    if (error instanceof JournalPersistenceError) {
      return error;
    }

    throw error;
  }

  throw new Error("Era esperada uma falha de persistência.");
}

async function getJournalDirectory(root: string): Promise<string> {
  return join(root, ".vl-stack", "executions");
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

describe("Execution Journal Store - falhas de persistência", () => {
  it("não publica o diário quando a escrita falha", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    const fs = createFileSystem({
      open: async (path, flags, mode) => {
        const handle = await nodeFs.open(path, flags, mode);

        return {
          writeFile: async () => {
            throw new Error("Falha simulada de escrita.");
          },
          sync: () => handle.sync(),
          close: () => handle.close(),
        };
      },
    });

    const error = await captureFailure(() =>
      saveExecutionJournal(journal, fs),
    );

    expect(error.committed).toBe(false);

    const directory = await getJournalDirectory(root);
    const files = await nodeFs.readdir(directory);

    expect(files).toHaveLength(0);
  });

  it("não publica o diário quando o sync do arquivo falha", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    const fs = createFileSystem({
      open: async (path, flags, mode) => {
        const handle = await nodeFs.open(path, flags, mode);

        return {
          writeFile: (data, encoding) =>
            handle.writeFile(data, encoding),
          sync: async () => {
            throw new Error("Falha simulada no sync do arquivo.");
          },
          close: () => handle.close(),
        };
      },
    });

    const error = await captureFailure(() =>
      saveExecutionJournal(journal, fs),
    );

    expect(error.committed).toBe(false);

    const files = await nodeFs.readdir(await getJournalDirectory(root));
    expect(files).toHaveLength(0);
  });

  it("não publica o diário quando o fechamento do arquivo falha", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    const fs = createFileSystem({
      open: async (path, flags, mode) => {
        const handle = await nodeFs.open(path, flags, mode);

        return {
          writeFile: (data, encoding) =>
            handle.writeFile(data, encoding),
          sync: () => handle.sync(),
          close: async () => {
            await handle.close();
            throw new Error("Falha simulada no fechamento.");
          },
        };
      },
    });

    const error = await captureFailure(() =>
      saveExecutionJournal(journal, fs),
    );

    expect(error.committed).toBe(false);

    const files = await nodeFs.readdir(await getJournalDirectory(root));
    expect(files).toHaveLength(0);
  });

  it("não publica o diário quando o rename falha", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    const fs = createFileSystem({
      rename: async () => {
        throw new Error("Falha simulada no rename.");
      },
    });

    const error = await captureFailure(() =>
      saveExecutionJournal(journal, fs),
    );

    expect(error.committed).toBe(false);

    const files = await nodeFs.readdir(await getJournalDirectory(root));
    expect(files).toHaveLength(0);
  });

  it("marca committed como true quando o sync do diretório falha", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));
    const directory = await getJournalDirectory(root);

    const fs = createFileSystem({
      open: async (path, flags, mode) => {
        const handle = await nodeFs.open(path, flags, mode);

        if (path === directory && flags === "r") {
          return {
            writeFile: (data, encoding) =>
              handle.writeFile(data, encoding),
            sync: async () => {
              throw new Error("Sync do diretório não suportado.");
            },
            close: () => handle.close(),
          };
        }

        return handle;
      },
    });

    const error = await captureFailure(() =>
      saveExecutionJournal(journal, fs),
    );

    expect(error.committed).toBe(true);

    const persisted = JSON.parse(
      await nodeFs.readFile(
        join(directory, `${journal.id}.json`),
        "utf8",
      ),
    );

    expect(persisted.id).toBe(journal.id);
  });

  it("marca committed como true quando o fechamento do diretório falha", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));
    const directory = await getJournalDirectory(root);

    const fs = createFileSystem({
      open: async (path, flags, mode) => {
        const handle = await nodeFs.open(path, flags, mode);

        if (path === directory && flags === "r") {
          return {
            writeFile: (data, encoding) =>
              handle.writeFile(data, encoding),
            sync: () => handle.sync(),
            close: async () => {
              await handle.close();
              throw new Error("Falha ao fechar diretório.");
            },
          };
        }

        return handle;
      },
    });

    const error = await captureFailure(() =>
      saveExecutionJournal(journal, fs),
    );

    expect(error.committed).toBe(true);

    const files = await nodeFs.readdir(directory);
    expect(files).toContain(`${journal.id}.json`);
  });

  it("preserva o erro original quando a limpeza do temporário também falha", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    const fs = createFileSystem({
      open: async (path, flags, mode) => {
        const handle = await nodeFs.open(path, flags, mode);

        return {
          writeFile: async () => {
            throw new Error("Erro original de escrita.");
          },
          sync: () => handle.sync(),
          close: () => handle.close(),
        };
      },
      unlink: async () => {
        throw new Error("Erro secundário de limpeza.");
      },
    });

    const error = await captureFailure(() =>
      saveExecutionJournal(journal, fs),
    );

    expect(error.committed).toBe(false);
    expect(error.causeValue).toBeInstanceOf(AggregateError);

    const causes = (error.causeValue as AggregateError).errors;

    expect(causes).toHaveLength(2);
    expect(String(causes[0])).toContain("Erro original de escrita.");
    expect(String(causes[1])).toContain("Erro secundário de limpeza");
  });

  it("não deixa arquivos temporários após uma falha de rename", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    const fs = createFileSystem({
      rename: async () => {
        throw new Error("Falha simulada no rename.");
      },
    });

    await captureFailure(() => saveExecutionJournal(journal, fs));

    const files = await nodeFs.readdir(await getJournalDirectory(root));

    expect(files.some((file) => file.endsWith(".tmp"))).toBe(false);
  });
});
