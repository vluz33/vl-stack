#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail

ROOT="$(pwd)"
PLANNER="packages/engine/src/planner.ts"
HELPER="packages/engine/src/dependency-materializer.ts"

if [ ! -f "$PLANNER" ]; then
  echo "ERRO: execute na raiz do vl-stack."
  exit 1
fi

if grep -q 'materializeDependencies' "$PLANNER"; then
  echo "A materialização já parece estar aplicada. Nenhuma alteração feita."
  exit 0
fi

BACKUP=".vl-stack-patch-backup-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP"
cp "$PLANNER" "$BACKUP/planner.ts"

cat > "$HELPER" <<'EOF'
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

  let rootPackage = packageFiles.find(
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

  const dependencies = {
    ...readDependencyGroup(
      rootManifest,
      "dependencies",
      "package.json",
    ),
    ...missingDependencies,
  };

  const devDependencies = {
    ...readDependencyGroup(
      rootManifest,
      "devDependencies",
      "package.json",
    ),
    ...missingDevDependencies,
  };

  rootManifest.dependencies = dependencies;
  rootManifest.devDependencies = devDependencies;

  const content = `${JSON.stringify(rootManifest, null, 2)}\n`;

  const rootOperation: PlanOperation = {
    type: "write-file",
    path: "package.json",
    content,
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
EOF

cat > /tmp/vl-stack-patch-planner.mjs <<'EOF'
import fs from "node:fs";

const path = "packages/engine/src/planner.ts";
let source = fs.readFileSync(path, "utf8");

const importMarker = 'import type { DependencyConflict, EngineInput, ExecutionPlan } from "./types";';

if (!source.includes(importMarker)) {
  throw new Error("Import esperado não encontrado no Planner.");
}

source = source.replace(
  importMarker,
  `${importMarker}\nimport { materializeDependencies } from "./dependency-materializer";`,
);

const operationMarker = `  const operations: ExecutionPlan["operations"] = createFileOperations(
    resolvedComponents,
    input,
  );`;

if (!source.includes(operationMarker)) {
  throw new Error("Bloco de criação de operações não encontrado.");
}

source = source.replace(
  operationMarker,
  `${operationMarker}

  const materializedOperations = materializeDependencies({
    operations,
    dependencies,
    devDependencies,
    projectName: input.config.project.name,
    packageManager: input.config.packageManager,
  });`,
);

const installMarker = `    const plannedFiles = operations.filter(`;

if (!source.includes(installMarker)) {
  throw new Error("Bloco de cálculo de installTargets não encontrado.");
}

source = source.replace(
  installMarker,
  `    const plannedFiles = materializedOperations.filter(`,
);

const pushMarker = `    operations.push({
      type: "install-dependencies",`;

if (!source.includes(pushMarker)) {
  throw new Error("Bloco de instalação não encontrado.");
}

source = source.replace(
  pushMarker,
  `    materializedOperations.push({
      type: "install-dependencies",`,
);

const returnMarker = `    operations,
  };
}`;

if (!source.includes(returnMarker)) {
  throw new Error("Retorno do plano não encontrado.");
}

source = source.replace(
  returnMarker,
  `    operations: materializedOperations,
  };
}`,
);

fs.writeFileSync(path, source);
EOF

node /tmp/vl-stack-patch-planner.mjs
rm /tmp/vl-stack-patch-planner.mjs

echo "Patch aplicado."
echo "Backup: $BACKUP"
