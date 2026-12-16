import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import {
  ComponentManifestSchema,
  type ComponentKind,
  type ComponentManifest,
  type ComponentReference,
} from "@vl-stack/contracts";
import { resolveDependencies } from "./resolve-dependencies";

const CATALOG_DIRECTORIES = {
  applications: "application",
  packages: "package",
  recipes: "recipe",
  presets: "preset",
} as const satisfies Record<string, ComponentKind>;

export interface Registry {
  components: ComponentManifest[];
  list(kind?: ComponentKind): ComponentManifest[];
  get(reference: ComponentReference): ComponentManifest | undefined;
  resolve(reference: ComponentReference): ComponentManifest[];
}

function componentKey(reference: ComponentReference): string {
  return `${reference.kind}:${reference.id}`;
}

async function readManifest(filePath: string): Promise<ComponentManifest> {
  let content: string;

  try {
    content = await readFile(filePath, "utf8");
  } catch (error) {
    throw new Error(`Não foi possível ler ${filePath}: ${String(error)}`, {
      cause: error,
    });
  }

  let raw: unknown;

  try {
    raw = JSON.parse(content);
  } catch {
    throw new Error(`JSON inválido em ${filePath}`);
  }

  const result = ComponentManifestSchema.safeParse(raw);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => {
        const path = issue.path.map(String).join(".");
        return `  - ${path || "manifest"}: ${issue.message}`;
      })
      .join("\n");

    throw new Error(`Manifesto inválido em ${filePath}:\n${details}`);
  }

  return result.data;
}

async function discoverComponents(
  catalogPath: string,
): Promise<ComponentManifest[]> {
  const components: ComponentManifest[] = [];

  for (const [directory, expectedKind] of Object.entries(CATALOG_DIRECTORIES)) {
    const categoryPath = join(catalogPath, directory);

    let entries;

    try {
      entries = await readdir(categoryPath, { withFileTypes: true });
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        continue;
      }

      throw error;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const manifestPath = join(categoryPath, entry.name, "manifest.json");
      const manifest = await readManifest(manifestPath);

      if (manifest.kind !== expectedKind) {
        throw new Error(
          `Tipo incorreto em ${manifestPath}: esperado "${expectedKind}", recebido "${manifest.kind}"`,
        );
      }

      if (manifest.id !== entry.name) {
        throw new Error(
          `O ID "${manifest.id}" não corresponde ao diretório "${entry.name}"`,
        );
      }

      components.push(manifest);
    }
  }

  return components;
}

export async function loadRegistry(catalogPath: string): Promise<Registry> {
  const components = await discoverComponents(catalogPath);
  const componentMap = new Map<string, ComponentManifest>();

  for (const component of components) {
    const key = componentKey(component);

    if (componentMap.has(key)) {
      throw new Error(`Componente duplicado: ${key}`);
    }

    componentMap.set(key, component);
  }

  for (const component of components) {
    for (const dependency of component.dependencies) {
      const key = componentKey(dependency);

      if (!componentMap.has(key)) {
        throw new Error(
          `Dependência inexistente "${key}" declarada por "${component.kind}:${component.id}"`,
        );
      }
    }
  }

  const registry: Registry = {
    components,

    list(kind) {
      return kind
        ? components.filter((component) => component.kind === kind)
        : [...components];
    },

    get(reference) {
      return componentMap.get(componentKey(reference));
    },

    resolve(reference) {
      return resolveDependencies(registry, reference);
    },
  };

  for (const component of components) {
    registry.resolve({ kind: component.kind, id: component.id });
  }

  return registry;
}
