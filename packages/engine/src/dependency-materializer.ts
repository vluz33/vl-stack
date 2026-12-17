import type { PlanOperation } from "./types";

type DependencyMap = Record<string, string>;

interface MaterializationInput {
  operations: PlanOperation[];
  dependencies: DependencyMap;
  devDependencies: DependencyMap;
  projectName: string;
  packageManager: string;
}

function parsePackageJson(
  content: string,
  path: string,
): Record<string, unknown> {
  let parsed: unknown;

  try {
    parsed = JSON.parse(content);
  } catch (error) {
    throw new Error(
      `package.json inválido em "${path}": ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed)
  ) {
    throw new Error(`package.json inválido em "${path}".`);
  }

  return parsed as Record<string, unknown>;
}

function readDependencyGroup(
  manifest: Record<string, unknown>,
  group: "dependencies" | "devDependencies",
  path: string,
): DependencyMap {
  const value = manifest[group];

  if (value === undefined) return {};

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new Error(
      `O campo "${group}" em "${path}" precisa ser um objeto.`,
    );
  }

  return value as DependencyMap;
}

export function materializeDependencies(
  input: MaterializationInput,
): PlanOperation[] {
  const packageFiles = input.operations.filter(
    (
      operation,
    ): operation is Extract<PlanOperation, { type: "write-file" }> =>
      operation.type === "write-file" &&
      operation.path.endsWith("package.json"),
  );

  const declaredDependencies = new Set<string>();
  const declaredDevDependencies = new Set<string>();

  const rootPackage = packageFiles.find(
    (file) => file.path === "package.json",
  );

  for (const file of packageFiles) {
    const manifest = parsePackageJson(file.content, file.path);

    for (const name of Object.keys(
      readDependencyGroup(manifest, "dependencies", file.path),
    )) {
      declaredDependencies.add(name);
    }

    for (const name of Object.keys(
      readDependencyGroup(manifest, "devDependencies", file.path),
    )) {
      declaredDevDependencies.add(name);
    }
  }

  const missingDependencies = Object.fromEntries(
    Object.entries(input.dependencies).filter(
      ([name]) => !declaredDependencies.has(name),
    ),
  );

  const missingDevDependencies = Object.fromEntries(
    Object.entries(input.devDependencies).filter(
      ([name]) => !declaredDevDependencies.has(name),
    ),
  );

  if (
    Object.keys(missingDependencies).length === 0 &&
    Object.keys(missingDevDependencies).length === 0
  ) {
    return input.operations;
  }

  const rootManifest = rootPackage
    ? parsePackageJson(rootPackage.content, rootPackage.path)
    : {
        name: input.projectName,
        private: true,
        packageManager: input.packageManager,
      };

  rootManifest.dependencies = {
    ...readDependencyGroup(rootManifest, "dependencies", "package.json"),
    ...missingDependencies,
  };

  rootManifest.devDependencies = {
    ...readDependencyGroup(rootManifest, "devDependencies", "package.json"),
    ...missingDevDependencies,
  };

  const rootOperation: PlanOperation = {
    type: "write-file",
    path: "package.json",
    content: `${JSON.stringify(rootManifest, null, 2)}\n`,
  };

  if (rootPackage) {
    return input.operations.map((operation) =>
      operation.type === "write-file" &&
      operation.path === "package.json"
        ? rootOperation
        : operation,
    );
  }

  return [...input.operations, rootOperation];
}
