import type {
  ExecutionPlan,
  PlanConflict,
  ProjectSnapshot,
} from "./types";

function normalizeRelativePath(filePath: string): string | undefined {
  if (!filePath.trim()) return undefined;

  const normalized = filePath.replace(/\\/g, "/");

  if (
    normalized.startsWith("/") ||
    /^[a-zA-Z]:/.test(normalized)
  ) {
    return undefined;
  }

  const segments = normalized.split("/").filter(Boolean);

  if (
    segments.length === 0 ||
    segments.some((segment) => segment === "..")
  ) {
    return undefined;
  }

  return segments
    .filter((segment) => segment !== ".")
    .join("/");
}

function detectFileConflicts(
  plan: ExecutionPlan,
  snapshot: ProjectSnapshot,
): PlanConflict[] {
  const conflicts: PlanConflict[] = [];

  for (const operation of plan.operations) {
    if (operation.type !== "write-file") continue;

    const normalizedPath = normalizeRelativePath(operation.path);

    if (!normalizedPath) {
      conflicts.push({
        code: "UNSAFE_FILE_PATH",
        severity: "error",
        target: operation.path,
        proposed: operation.path,
        message: `Caminho de arquivo inválido ou inseguro: "${operation.path}"`,
      });

      continue;
    }

    const existingContent = snapshot.files[normalizedPath];

    if (
      existingContent !== undefined &&
      existingContent !== operation.content
    ) {
      conflicts.push({
        code: "FILE_ALREADY_EXISTS",
        severity: "error",
        target: normalizedPath,
        existing: existingContent,
        proposed: operation.content,
        message: `O arquivo "${normalizedPath}" já existe e possui conteúdo diferente.`,
      });
    }
  }

  return conflicts;
}

function detectDependencyConflicts(
  plan: ExecutionPlan,
  snapshot: ProjectSnapshot,
): PlanConflict[] {
  const conflicts: PlanConflict[] = [];

  for (const operation of plan.operations) {
    if (operation.type !== "install-dependencies") continue;

    const dependencyGroups = [
      {
        type: "dependencies",
        proposed: operation.dependencies,
        existing: snapshot.dependencies,
        opposite: snapshot.devDependencies,
      },
      {
        type: "devDependencies",
        proposed: operation.devDependencies,
        existing: snapshot.devDependencies,
        opposite: snapshot.dependencies,
      },
    ] as const;

    for (const group of dependencyGroups) {
      for (const [packageName, proposedVersion] of Object.entries(
        group.proposed,
      )) {
        const existingVersion = group.existing[packageName];
        const oppositeVersion = group.opposite[packageName];

        if (
          existingVersion !== undefined &&
          existingVersion !== proposedVersion
        ) {
          conflicts.push({
            code: "DEPENDENCY_VERSION_MISMATCH",
            severity: "error",
            target: packageName,
            existing: existingVersion,
            proposed: proposedVersion,
            message:
              `A dependência "${packageName}" já possui a versão ` +
              `"${existingVersion}" em ${group.type}, mas o plano solicita ` +
              `"${proposedVersion}".`,
          });
        }

        if (
          oppositeVersion !== undefined &&
          oppositeVersion !== proposedVersion
        ) {
          conflicts.push({
            code: "DEPENDENCY_VERSION_MISMATCH",
            severity: "error",
            target: packageName,
            existing: oppositeVersion,
            proposed: proposedVersion,
            message:
              `A dependência "${packageName}" possui a versão ` +
              `"${oppositeVersion}" no outro grupo de dependências, ` +
              `mas o plano solicita "${proposedVersion}".`,
          });
        }
      }
    }
  }

  return conflicts;
}

export function detectConflicts(
  plan: ExecutionPlan,
  snapshot: ProjectSnapshot,
): PlanConflict[] {
  return [
    ...detectFileConflicts(plan, snapshot),
    ...detectDependencyConflicts(plan, snapshot),
  ];
}
