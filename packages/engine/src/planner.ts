import type {
  ComponentKind,
  ComponentManifest,
  ComponentReference,
} from "@vl-stack/contracts";
import type { DependencyConflict, EngineInput, ExecutionPlan } from "./types";
import { materializeDependencies } from "./dependency-materializer";
import { getPackageManagerDefinition } from "./package-managers";

const TEMPLATE_TOKEN = /\{\{([a-zA-Z][a-zA-Z0-9_.]*)\}\}/g;

type TemplateContext = Record<string, string>;

type WriteFileOperation = Extract<
  ExecutionPlan["operations"][number],
  { type: "write-file" }
>;

function renderTemplate(
  content: string,
  context: TemplateContext,
  component: string,
): string {
  const escapedOpen = "\u0000VL_TEMPLATE_OPEN\u0000";
  const escapedClose = "\u0000VL_TEMPLATE_CLOSE\u0000";

  return content
    .replace(/\\\{\{/g, escapedOpen)
    .replace(/\\\}\}/g, escapedClose)
    .replace(TEMPLATE_TOKEN, (_token, key: string) => {
      const value = context[key];
      if (value === undefined) {
        throw new Error(
          `Variável de template desconhecida "${key}" em ${component}`,
        );
      }
      return value;
    })
    .replace(/\{\{[^{}]*\}\}/g, (token) => {
      throw new Error(
        `Expressão de template inválida ${token} em ${component}`,
      );
    })
    .replaceAll(escapedOpen, "{{")
    .replaceAll(escapedClose, "}}");
}

function validateTemplatePath(path: string, component: string): string {
  if (path.includes("\\") || path.startsWith("/") || /^[a-zA-Z]:/.test(path)) {
    throw new Error(`Caminho de template inseguro "${path}" em ${component}`);
  }
  const segments = path.split("/");
  if (
    segments.some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new Error(`Caminho de template inseguro "${path}" em ${component}`);
  }
  return segments.join("/");
}

function createFileOperations(
  components: ComponentManifest[],
  input: EngineInput,
): WriteFileOperation[] {
  const context: TemplateContext = {
    "project.name": input.config.project.name,
    "project.scope": input.config.project.scope,
    "project.description": input.config.project.description ?? "",
    "project.packageManager": input.config.packageManager,
  };
  const files = new Map<string, { content: string; component: string }>();

  for (const component of components) {
    const componentName = `${component.kind}:${component.id}`;
    for (const file of component.files) {
      const path = validateTemplatePath(file.path, componentName);
      const existing = files.get(path);
      if (existing) {
        throw new Error(
          `Arquivo de template duplicado "${path}" declarado por ${existing.component} e ${componentName}`,
        );
      }
      files.set(path, {
        content: renderTemplate(file.content, context, componentName),
        component: componentName,
      });
    }
  }

  return [...files.entries()].map(([path, file]) => ({
    type: "write-file",
    path,
    content: file.content,
  }));
}

function configureWorkspace(
  operations: WriteFileOperation[],
  packageManager: EngineInput["config"]["packageManager"],
): WriteFileOperation[] {
  const definition = getPackageManagerDefinition(packageManager);
  const hasPnpmWorkspace = operations.some(
    (operation) => operation.path === "pnpm-workspace.yaml",
  );

  if (
    !hasPnpmWorkspace ||
    definition.workspaceConfig === "pnpm-workspace.yaml"
  ) {
    return operations;
  }

  const workspacePackages = ["apps/*", "packages/*"];
  const result = operations.filter(
    (operation) => operation.path !== "pnpm-workspace.yaml",
  );

  const rootPackageIndex = result.findIndex(
    (operation) => operation.path === "package.json",
  );

  if (rootPackageIndex === -1) {
    throw new Error(
      `O preset declara pnpm-workspace.yaml, mas não fornece package.json na raiz para ${packageManager}.`,
    );
  }

  const rootPackage = result[rootPackageIndex];

  let packageJson: Record<string, unknown>;

  try {
    packageJson = JSON.parse(rootPackage.content) as Record<string, unknown>;
  } catch {
    throw new Error("O package.json da raiz contém JSON inválido.");
  }

  packageJson.workspaces = workspacePackages;

  result[rootPackageIndex] = {
    ...rootPackage,
    content: `${JSON.stringify(packageJson, null, 2)}\n`,
  };

  return result;
}

function getSelectedComponents(
  config: EngineInput["config"],
): ComponentReference[] {
  const selected: ComponentReference[] = [];

  const categories: Array<{
    kind: ComponentKind;
    ids: string[];
  }> = [
    { kind: "application", ids: config.applications },
    { kind: "package", ids: config.packages },
    { kind: "recipe", ids: config.recipes },
    { kind: "preset", ids: config.presets },
  ];

  for (const category of categories) {
    for (const id of category.ids) {
      selected.push({ kind: category.kind, id });
    }
  }

  return selected;
}

function resolveComponents(
  registry: EngineInput["registry"],
  selected: ComponentReference[],
): ComponentManifest[] {
  const resolved: ComponentManifest[] = [];
  const visited = new Set<string>();

  for (const reference of selected) {
    const components = registry.resolve(reference);

    for (const component of components) {
      const key = `${component.kind}:${component.id}`;

      if (visited.has(key)) continue;

      visited.add(key);
      resolved.push(component);
    }
  }

  return resolved;
}

function mergeDependencies(
  components: ComponentManifest[],
  dependencyType: "packageDependencies" | "devPackageDependencies",
): Record<string, string> {
  const dependencies: Record<string, string> = {};
  const origins = new Map<string, string>();

  const outputType =
    dependencyType === "packageDependencies"
      ? "dependencies"
      : "devDependencies";

  const conflicts: DependencyConflict[] = [];

  for (const component of components) {
    const declared = component[dependencyType];

    for (const [packageName, version] of Object.entries(declared)) {
      const existingVersion = dependencies[packageName];

      if (existingVersion !== undefined && existingVersion !== version) {
        conflicts.push({
          packageName,
          existingVersion,
          conflictingVersion: version,
          dependencyType: outputType,
          component: `${component.kind}:${component.id}`,
        });

        continue;
      }

      if (existingVersion === undefined) {
        dependencies[packageName] = version;
        origins.set(packageName, `${component.kind}:${component.id}`);
      }
    }
  }

  if (conflicts.length > 0) {
    const details = conflicts
      .map(
        (conflict) =>
          `  - ${conflict.packageName}: ${conflict.existingVersion} versus ${conflict.conflictingVersion} em ${conflict.component}`,
      )
      .join("\n");

    throw new Error(`Conflito de versões em ${outputType}:\n${details}`);
  }

  return dependencies;
}

export function createExecutionPlan(input: EngineInput): ExecutionPlan {
  const selectedComponents = getSelectedComponents(input.config);
  const resolvedComponents = resolveComponents(
    input.registry,
    selectedComponents,
  );

  const dependencies = mergeDependencies(
    resolvedComponents,
    "packageDependencies",
  );

  const devDependencies = mergeDependencies(
    resolvedComponents,
    "devPackageDependencies",
  );

  const fileOperations = normalizePackageManagerMetadata(
    configureWorkspace(
      createFileOperations(resolvedComponents, input),
      input.config.packageManager,
    ),
    input.config.packageManager,
  );

  const operations: ExecutionPlan["operations"] = materializeDependencies({
    operations: fileOperations,
    dependencies,
    devDependencies,
    projectName: input.config.project.name,
    packageManager: input.config.packageManager,
  });

  if (
    Object.keys(dependencies).length > 0 ||
    Object.keys(devDependencies).length > 0
  ) {
    const plannedFiles = operations.filter(
      (operation) => operation.type === "write-file",
    );

    const packageManagerDefinition = getPackageManagerDefinition(
      input.config.packageManager,
    );

    const hasWorkspace = plannedFiles.some((operation) => {
      if (operation.path !== packageManagerDefinition.workspaceConfig) {
        return false;
      }

      if (operation.path === "pnpm-workspace.yaml") {
        return true;
      }

      if (operation.path !== "package.json") {
        return false;
      }

      try {
        const packageJson = JSON.parse(operation.content) as {
          workspaces?: unknown;
        };
        return (
          Array.isArray(packageJson.workspaces) &&
          packageJson.workspaces.length > 0
        );
      } catch {
        return false;
      }
    });

    const packageDirectories = [
      ...new Set(
        plannedFiles
          .filter((operation) => operation.path.endsWith("/package.json"))
          .map((operation) => operation.path.slice(0, -"/package.json".length)),
      ),
    ];

    const installTargets = hasWorkspace
      ? ["."]
      : packageDirectories.length > 0
        ? packageDirectories
        : ["."];

    operations.push({
      type: "install-dependencies",
      packageManager: input.config.packageManager,
      dependencies,
      devDependencies,
      installTargets,
    });
  }

  return {
    planVersion: 1,
    project: {
      name: input.config.project.name,
      scope: input.config.project.scope,
      description: input.config.project.description,
      root: input.projectRoot,
      packageManager: input.config.packageManager,
    },
    selectedComponents,
    resolvedComponents,
    operations,
  };
}

function normalizePackageManagerMetadata(
  operations: ExecutionPlan["operations"],
  packageManager: EngineInput["config"]["packageManager"],
): ExecutionPlan["operations"] {
  if (packageManager === "pnpm") {
    return operations;
  }

  return operations.map((operation) => {
    if (operation.type !== "write-file" || operation.path !== "package.json") {
      return operation;
    }

    let packageJson: Record<string, unknown>;

    try {
      packageJson = JSON.parse(operation.content) as Record<string, unknown>;
    } catch {
      throw new Error("O package.json da raiz contém JSON inválido.");
    }

    delete packageJson.packageManager;

    return {
      ...operation,
      content: `${JSON.stringify(packageJson, null, 2)}\n`,
    };
  });
}
