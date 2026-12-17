import { describe, expect, it } from "vitest";
import { materializeDependencies } from "./dependency-materializer";
import type { PlanOperation } from "./types";

function writeFile(path: string, content: string): PlanOperation {
  return { type: "write-file", path, content };
}

const baseInput = {
  dependencies: {
    zod: "^4.1.0",
    "drizzle-orm": "^0.44.0",
  },
  devDependencies: {
    vitest: "^3.2.0",
  },
  projectName: "test-project",
  packageManager: "pnpm",
};

describe("dependency materializer", () => {
  it("adiciona dependências ausentes ao package.json raiz", () => {
    const operations = [
      writeFile(
        "packages/core/package.json",
        JSON.stringify({
          name: "@test/core",
          dependencies: { zod: "^4.1.0" },
        }),
      ),
    ];

    const result = materializeDependencies({
      ...baseInput,
      operations,
    });

    const root = result.find(
      (operation) =>
        operation.type === "write-file" &&
        operation.path === "package.json",
    );

    expect(root?.type).toBe("write-file");

    if (root?.type !== "write-file") {
      throw new Error("package.json raiz não foi criado.");
    }

    const manifest = JSON.parse(root.content);

    expect(manifest.dependencies).toEqual({
      "drizzle-orm": "^0.44.0",
    });
    expect(manifest.devDependencies).toEqual({
      vitest: "^3.2.0",
    });
    expect(manifest.private).toBe(true);
    expect(manifest.packageManager).toBe("pnpm");
  });

  it("preserva campos e dependências existentes no package.json raiz", () => {
    const operations = [
      writeFile(
        "package.json",
        JSON.stringify({
          name: "existing-project",
          private: true,
          scripts: { test: "vitest run" },
          dependencies: { express: "^5.0.0" },
          devDependencies: { typescript: "^5.9.0" },
        }),
      ),
    ];

    const result = materializeDependencies({
      ...baseInput,
      operations,
    });

    const root = result.find(
      (operation) =>
        operation.type === "write-file" &&
        operation.path === "package.json",
    );

    if (root?.type !== "write-file") {
      throw new Error("package.json raiz não encontrado.");
    }

    const manifest = JSON.parse(root.content);

    expect(manifest.name).toBe("existing-project");
    expect(manifest.scripts).toEqual({ test: "vitest run" });
    expect(manifest.dependencies).toEqual({
      express: "^5.0.0",
      zod: "^4.1.0",
      "drizzle-orm": "^0.44.0",
    });
    expect(manifest.devDependencies).toEqual({
      typescript: "^5.9.0",
      vitest: "^3.2.0",
    });
  });

  it("não cria alterações quando todas as dependências já existem", () => {
    const operations = [
      writeFile(
        "package.json",
        JSON.stringify({
          name: "test-project",
          dependencies: {
            zod: "^4.1.0",
            "drizzle-orm": "^0.44.0",
          },
          devDependencies: { vitest: "^3.2.0" },
        }),
      ),
    ];

    const result = materializeDependencies({
      ...baseInput,
      operations,
    });

    expect(result).toBe(operations);
  });

  it("não duplica dependências declaradas em outros packages", () => {
    const operations = [
      writeFile(
        "packages/core/package.json",
        JSON.stringify({
          name: "@test/core",
          dependencies: { zod: "^4.1.0" },
        }),
      ),
      writeFile(
        "package.json",
        JSON.stringify({ name: "test-project" }),
      ),
    ];

    const result = materializeDependencies({
      ...baseInput,
      operations,
    });

    const root = result.find(
      (operation) =>
        operation.type === "write-file" &&
        operation.path === "package.json",
    );

    if (root?.type !== "write-file") {
      throw new Error("package.json raiz não encontrado.");
    }

    const manifest = JSON.parse(root.content);

    expect(manifest.dependencies).toEqual({
      "drizzle-orm": "^0.44.0",
    });
  });

  it("rejeita package.json inválido", () => {
    const operations = [
      writeFile("package.json", "{ invalid json"),
    ];

    expect(() =>
      materializeDependencies({
        ...baseInput,
        operations,
      }),
    ).toThrow(/package\.json inválido/);
  });
});
