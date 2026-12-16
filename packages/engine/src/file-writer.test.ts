import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { rollbackFileWrite, writePlannedFile } from "./file-writer";

const temporaryDirectories: string[] = [];

async function createProject(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "vl-stack-writer-"));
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
    const outside = await mkdtemp(join(tmpdir(), "vl-stack-outside-"));
    temporaryDirectories.push(outside);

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
});
