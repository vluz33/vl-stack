import type {
  ComponentKind,
  ComponentManifest,
  ComponentReference,
} from "@vl-stack/contracts";
import type {
  DependencyConflict,
  EngineInput,
  ExecutionPlan,
} from "./types";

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

      if (
        existingVersion !== undefined &&
        existingVersion !== version
      ) {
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

    throw new Error(
      `Conflito de versões em ${outputType}:\n${details}`,
    );
  }

  return dependencies;
}

export function createExecutionPlan(
  input: EngineInput,
): ExecutionPlan {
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

  const operations: ExecutionPlan["operations"] = [];

  if (
    Object.keys(dependencies).length > 0 ||
    Object.keys(devDependencies).length > 0
  ) {
    operations.push({
      type: "install-dependencies",
      packageManager: input.config.packageManager,
      dependencies,
      devDependencies,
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
