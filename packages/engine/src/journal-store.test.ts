import { afterEach, describe, expect, it } from "vitest";
import {
  lstat,
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  createExecutionJournal,
  transitionExecutionJournal,
} from "./execution-journal";
import {
  listExecutionJournals,
  loadExecutionJournal,
  saveExecutionJournal,
} from "./journal-store";
import type { ExecutionPlan } from "./types";

const temporaryDirectories: string[] = [];

async function createProject(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "vl-stack-journal-"));
  temporaryDirectories.push(root);
  return root;
}

function createPlan(root: string): ExecutionPlan {
  return {
    planVersion: 1,
    project: {
      name: "journal-test",
      scope: "@test",
      root,
      packageManager: "pnpm",
    },
    selectedComponents: [],
    resolvedComponents: [],
    operations: [
      {
        type: "write-file",
        path: "src/index.ts",
        content: "export {};",
      },
    ],
  };
}

async function createCompletedJournal(root: string, date: string) {
  let journal = createExecutionJournal(
    createPlan(root),
    new Date(date),
  );

  journal = transitionExecutionJournal(journal, { type: "start" });
  journal = transitionExecutionJournal(journal, {
    type: "operation-started",
    index: 0,
  });
  journal = transitionExecutionJournal(journal, {
    type: "operation-succeeded",
    index: 0,
  });
  journal = transitionExecutionJournal(journal, {
    type: "completed",
  });

  return journal;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

describe("Execution Journal Store", () => {
  it("salva e recupera um diário", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    await saveExecutionJournal(journal);

    const loaded = await loadExecutionJournal(root, journal.id);

    expect(loaded).toEqual(journal);
  });

  it("persiste atualizações do diário", async () => {
    const root = await createProject();
    let journal = createExecutionJournal(createPlan(root));

    await saveExecutionJournal(journal);

    journal = transitionExecutionJournal(journal, { type: "start" });

    await saveExecutionJournal(journal);

    const loaded = await loadExecutionJournal(root, journal.id);

    expect(loaded?.status).toBe("running");
  });

  it("armazena os diários no diretório correto", async () => {
    const root = await createProject();
    const journal = createExecutionJournal(createPlan(root));

    await saveExecutionJournal(journal);

    const filePath = join(
      root,
      ".vl-stack",
      "executions",
      `${journal.id}.json`,
    );

    const stats = await lstat(filePath);

    expect(stats.isFile()).toBe(true);
  });

  it("retorna null quando o diário não existe", async () => {
    const root = await createProject();

    const loaded = await loadExecutionJournal(
      root,
      "123e4567-e89b-42d3-a456-426614174000",
    );

    expect(loaded).toBeNull();
  });

  it("rejeita IDs inválidos", async () => {
    const root = await createProject();

    await expect(
      loadExecutionJournal(root, "../../package.json"),
    ).rejects.toThrow(/ID de execução inválido/);
  });

  it("lista os diários do projeto em ordem decrescente de criação", async () => {
    const root = await createProject();

    const older = await createCompletedJournal(
      root,
      "2026-12-14T10:00:00.000Z",
    );

    const newer = await createCompletedJournal(
      root,
      "2026-12-15T10:00:00.000Z",
    );

    await saveExecutionJournal(older);
    await saveExecutionJournal(newer);

    const journals = await listExecutionJournals(root);

    expect(journals).toHaveLength(2);
    expect(journals[0].id).toBe(newer.id);
    expect(journals[1].id).toBe(older.id);
  });

  it("rejeita um diário com JSON inválido", async () => {
    const root = await createProject();
    const id = "123e4567-e89b-42d3-a456-426614174000";
    const directory = join(root, ".vl-stack", "executions");

    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, `${id}.json`), "{ inválido");

    await expect(loadExecutionJournal(root, id)).rejects.toThrow(
      /JSON inválido/,
    );
  });

  it("rejeita uma pasta de persistência que seja link simbólico", async () => {
    const root = await createProject();
    const external = join(root, "external");
    const metadata = join(root, ".vl-stack");

    await mkdir(external);
    await symlink(external, metadata);

    const journal = createExecutionJournal(createPlan(root));

    await expect(saveExecutionJournal(journal)).rejects.toThrow(
      /inseguro ou inválido/,
    );
  });

  it("não modifica o diário original após uma atualização persistida", async () => {
    const root = await createProject();
    const original = createExecutionJournal(createPlan(root));

    await saveExecutionJournal(original);

    const updated = transitionExecutionJournal(original, {
      type: "start",
    });

    await saveExecutionJournal(updated);

    const originalFromDisk = JSON.parse(
      await readFile(
        join(
          root,
          ".vl-stack",
          "executions",
          `${original.id}.json`,
        ),
        "utf8",
      ),
    );

    expect(originalFromDisk.status).toBe("running");
    expect(original.status).toBe("pending");
  });
});
