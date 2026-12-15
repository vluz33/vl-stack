import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadRegistry } from "./load-registry";

describe("Registry", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "vl-stack-registry-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  async function createComponent(
    directory: string,
    manifest: Record<string, unknown>,
  ) {
    const componentPath = join(root, directory);

    await mkdir(componentPath, { recursive: true });
    await writeFile(
      join(componentPath, "manifest.json"),
      JSON.stringify(manifest, null, 2),
    );
  }

  function manifest(
    kind: string,
    id: string,
    dependencies: Array<{ kind: string; id: string }> = [],
  ) {
    return {
      schemaVersion: 1,
      kind,
      id,
      name: id,
      version: "1.0.0",
      description: `Componente ${id}`,
      dependencies,
    };
  }

  it("deve descobrir e listar componentes", async () => {
    await createComponent(
      "applications/web",
      manifest("application", "web"),
    );

    await createComponent(
      "packages/core",
      manifest("package", "core"),
    );

    const registry = await loadRegistry(root);

    expect(registry.list()).toHaveLength(2);
    expect(registry.list("application")).toHaveLength(1);
    expect(registry.list("package")).toHaveLength(1);
  });

  it("deve resolver dependências na ordem correta", async () => {
    await createComponent(
      "packages/core",
      manifest("package", "core"),
    );

    await createComponent(
      "recipes/drizzle",
      manifest("recipe", "drizzle", [
        { kind: "package", id: "core" },
      ]),
    );

    await createComponent(
      "presets/fullstack",
      manifest("preset", "fullstack", [
        { kind: "recipe", id: "drizzle" },
      ]),
    );

    const registry = await loadRegistry(root);

    const resolved = registry.resolve({
      kind: "preset",
      id: "fullstack",
    });

    expect(resolved.map((item) => item.id)).toEqual([
      "core",
      "drizzle",
      "fullstack",
    ]);
  });

  it("deve rejeitar dependências inexistentes", async () => {
    await createComponent(
      "presets/fullstack",
      manifest("preset", "fullstack", [
        { kind: "package", id: "missing" },
      ]),
    );

    await expect(loadRegistry(root)).rejects.toThrow(
      'Dependência inexistente "package:missing"',
    );
  });

  it("deve detectar ciclos de dependências", async () => {
    await createComponent(
      "packages/a",
      manifest("package", "a", [
        { kind: "package", id: "b" },
      ]),
    );

    await createComponent(
      "packages/b",
      manifest("package", "b", [
        { kind: "package", id: "a" },
      ]),
    );

    await expect(loadRegistry(root)).rejects.toThrow(
      "Ciclo de dependências detectado",
    );
  });

  it("deve rejeitar manifestos inválidos", async () => {
    await createComponent("packages/core", {
      kind: "package",
      id: "core",
      name: "Core",
    });

    await expect(loadRegistry(root)).rejects.toThrow(
      "Manifesto inválido",
    );
  });
});
