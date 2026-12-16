import {
  lstat,
  mkdir,
  open,
  readFile,
  rmdir,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  rollbackFileWrite,
  writePlannedFile,
  type FileWriterFileSystem,
} from "./file-writer";

const temporaryDirectories: string[] = [];

async function createProject(): Promise<string> {
  const root = await import("node:fs/promises").then(({ mkdtemp }) =>
    mkdtemp(join(tmpdir(), "vl-stack-writer-")),
  );

  temporaryDirectories.push(root);
  return root;
}

function createFileSystem(
  overrides: Partial<FileWriterFileSystem> = {},
): FileWriterFileSystem {
  return {
    lstat,
    mkdir,
    open,
    readFile,
    rmdir,
    unlink,
    ...overrides,
  };
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("File Writer", () => {
  it("cria um arquivo e seus diretórios", async () => {
    const root = await createProject();

    const result = await writePlannedFile(root, {
      type: "write-file",
      path: "src/modules/example.ts",
      content: "export const value = 42;",
    });

    expect(result.changed).toBe(true);
    expect(result.receipt.created).toBe(true);
    expect(result.receipt.createdDirectories).toEqual([
      "src",
      join("src", "modules"),
    ]);

    await expect(
      readFile(join(root, "src/modules/example.ts"), "utf8"),
    ).resolves.toBe("export const value = 42;");
  });

  it("não altera um arquivo que já possui o mesmo conteúdo", async () => {
    const root = await createProject();
    await writeFile(join(root, "existing.ts"), "same");

    const result = await writePlannedFile(root, {
      type: "write-file",
      path: "existing.ts",
      content: "same",
    });

    expect(result.changed).toBe(false);
    expect(result.receipt.created).toBe(false);
  });

  it("recusa sobrescrever conteúdo diferente", async () => {
    const root = await createProject();
    await writeFile(join(root, "existing.ts"), "original");

    await expect(
      writePlannedFile(root, {
        type: "write-file",
        path: "existing.ts",
        content: "replacement",
      }),
    ).rejects.toThrow("conteúdo diferente");

    await expect(readFile(join(root, "existing.ts"), "utf8")).resolves.toBe(
      "original",
    );
  });

  it("remove no rollback somente o arquivo criado", async () => {
    const root = await createProject();

    const result = await writePlannedFile(root, {
      type: "write-file",
      path: "src/generated.ts",
      content: "generated",
    });

    await rollbackFileWrite(root, result.receipt);

    await expect(
      readFile(join(root, "src/generated.ts"), "utf8"),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("não remove um arquivo modificado depois da criação", async () => {
    const root = await createProject();

    const result = await writePlannedFile(root, {
      type: "write-file",
      path: "generated.ts",
      content: "generated",
    });

    await writeFile(join(root, "generated.ts"), "changed by someone else");

    await expect(rollbackFileWrite(root, result.receipt)).rejects.toThrow(
      "foi alterado",
    );

    await expect(readFile(join(root, "generated.ts"), "utf8")).resolves.toBe(
      "changed by someone else",
    );
  });

  it("rejeita caminhos que tentam escapar da raiz", async () => {
    const root = await createProject();

    await expect(
      writePlannedFile(root, {
        type: "write-file",
        path: "../outside.ts",
        content: "unsafe",
      }),
    ).rejects.toThrow("inseguro");
  });

  it("rejeita diretórios simbólicos no caminho de destino", async () => {
    const root = await createProject();
    const outside = await createProject();

    await symlink(outside, join(root, "linked"));

    await expect(
      writePlannedFile(root, {
        type: "write-file",
        path: "linked/generated.ts",
        content: "unsafe",
      }),
    ).rejects.toThrow("inseguro");
  });

  it("não remove diretórios que receberam outros arquivos", async () => {
    const root = await createProject();

    const result = await writePlannedFile(root, {
      type: "write-file",
      path: "src/generated.ts",
      content: "generated",
    });

    await writeFile(join(root, "src/other.ts"), "keep");

    await rollbackFileWrite(root, result.receipt);

    await expect(readFile(join(root, "src/other.ts"), "utf8")).resolves.toBe(
      "keep",
    );
  });

  it("limpa diretórios criados quando um mkdir intermediário falha", async () => {
    const root = await createProject();
    let calls = 0;

    const fs = createFileSystem({
      mkdir: async (...args) => {
        calls += 1;

        if (calls === 2) {
          throw new Error("Falha simulada no mkdir");
        }

        await mkdir(...args);
      },
    });

    await expect(
      writePlannedFile(
        root,
        {
          type: "write-file",
          path: "src/modules/example.ts",
          content: "content",
        },
        fs,
      ),
    ).rejects.toThrow("Falha simulada no mkdir");

    await expect(lstat(join(root, "src"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("remove o arquivo parcial quando writeFile falha", async () => {
    const root = await createProject();
    const failure = new Error("Falha simulada no writeFile");

    const fs = createFileSystem({
      open: async (...args) => {
        const handle = await open(...args);

        vi.spyOn(handle, "writeFile").mockRejectedValue(failure);

        return handle;
      },
    });

    await expect(
      writePlannedFile(
        root,
        {
          type: "write-file",
          path: "src/generated.ts",
          content: "content",
        },
        fs,
      ),
    ).rejects.toBe(failure);

    await expect(lstat(join(root, "src/generated.ts"))).rejects.toMatchObject({
      code: "ENOENT",
    });

    await expect(lstat(join(root, "src"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("remove o arquivo parcial quando sync falha", async () => {
    const root = await createProject();
    const failure = new Error("Falha simulada no sync");

    const fs = createFileSystem({
      open: async (...args) => {
        const handle = await open(...args);

        vi.spyOn(handle, "sync").mockRejectedValue(failure);

        return handle;
      },
    });

    await expect(
      writePlannedFile(
        root,
        {
          type: "write-file",
          path: "generated.ts",
          content: "content",
        },
        fs,
      ),
    ).rejects.toBe(failure);

    await expect(lstat(join(root, "generated.ts"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("tenta limpar o arquivo mesmo quando close falha", async () => {
    const root = await createProject();
    const failure = new Error("Falha simulada no close");

    const fs = createFileSystem({
      open: async (...args) => {
        const handle = await open(...args);
        const originalClose = handle.close.bind(handle);

        vi.spyOn(handle, "close").mockImplementation(async () => {
          await originalClose();
          throw failure;
        });

        return handle;
      },
    });

    await expect(
      writePlannedFile(
        root,
        {
          type: "write-file",
          path: "generated.ts",
          content: "content",
        },
        fs,
      ),
    ).rejects.toMatchObject({
      name: "AggregateError",
    });

    await expect(lstat(join(root, "generated.ts"))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("preserva o erro original quando unlink também falha", async () => {
    const root = await createProject();
    const failure = new Error("Falha simulada no writeFile");
    const cleanupFailure = new Error("Falha simulada no unlink");

    const fs = createFileSystem({
      open: async (...args) => {
        const handle = await open(...args);

        vi.spyOn(handle, "writeFile").mockRejectedValue(failure);

        return handle;
      },
      unlink: async () => {
        throw cleanupFailure;
      },
    });

    let captured: unknown;

    try {
      await writePlannedFile(
        root,
        {
          type: "write-file",
          path: "generated.ts",
          content: "content",
        },
        fs,
      );
    } catch (error) {
      captured = error;
    }

    expect(captured).toBeInstanceOf(AggregateError);
    expect((captured as AggregateError).errors).toContain(failure);
    const errors = (captured as AggregateError).errors as Error[];

    expect(
      errors.some(
        (error) =>
          error.message.includes("Não foi possível remover") &&
          error.cause === cleanupFailure,
      ),
    ).toBe(true);
  });

  it("continua a limpeza dos diretórios quando um rmdir falha", async () => {
    const root = await createProject();
    const failure = new Error("Falha simulada no writeFile");
    const cleanupFailure = new Error("Falha simulada no rmdir");
    let rmdirCalls = 0;

    const fs = createFileSystem({
      open: async (...args) => {
        const handle = await open(...args);

        vi.spyOn(handle, "writeFile").mockRejectedValue(failure);

        return handle;
      },
      rmdir: async (...args) => {
        rmdirCalls += 1;

        if (rmdirCalls === 1) {
          throw cleanupFailure;
        }

        return rmdir(...args);
      },
    });

    await expect(
      writePlannedFile(
        root,
        {
          type: "write-file",
          path: "src/modules/generated.ts",
          content: "content",
        },
        fs,
      ),
    ).rejects.toMatchObject({
      name: "AggregateError",
    });

    expect(rmdirCalls).toBe(2);
  });
});
