import {
  ComponentManifestSchema,
  ComponentReferenceSchema,
  ProjectMetadataSchema,
} from "@vl-stack/contracts";

import type {
  PlanValidationIssue,
  PlanValidationResult,
} from "./types";

type UnknownRecord = Record<string, unknown>;

const PACKAGE_MANAGERS = new Set([
  "pnpm",
  "npm",
  "yarn",
  "bun",
]);

const PACKAGE_NAME_PATTERN =
  /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;

function isRecord(value: unknown): value is UnknownRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function componentKey(kind: string, id: string): string {
  return `${kind}:${id}`;
}

function normalizeRelativePath(
  filePath: string,
): string | undefined {
  if (!filePath.trim()) {
    return undefined;
  }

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

  const result = segments
    .filter((segment) => segment !== ".")
    .join("/");

  return result || undefined;
}

function addIssue(
  issues: PlanValidationIssue[],
  issue: PlanValidationIssue,
): void {
  issues.push(issue);
}

function validateProject(
  project: unknown,
  issues: PlanValidationIssue[],
): void {
  if (!isRecord(project)) {
    addIssue(issues, {
      code: "INVALID_PROJECT",
      severity: "error",
      path: "project",
      message: "Os metadados do projeto devem ser um objeto.",
    });

    return;
  }

  const metadata = ProjectMetadataSchema.safeParse({
    name: project.name,
    scope: project.scope,
    ...(project.description === undefined
      ? {}
      : { description: project.description }),
  });

  if (!metadata.success) {
    for (const issue of metadata.error.issues) {
      addIssue(issues, {
        code: "INVALID_PROJECT",
        severity: "error",
        path: `project.${issue.path.join(".")}`,
        message: issue.message,
      });
    }
  }

  if (
    typeof project.root !== "string" ||
    !project.root.trim()
  ) {
    addIssue(issues, {
      code: "INVALID_PROJECT",
      severity: "error",
      path: "project.root",
      message: "A raiz do projeto deve ser uma string não vazia.",
    });
  }

  if (
    typeof project.packageManager !== "string" ||
    !PACKAGE_MANAGERS.has(project.packageManager)
  ) {
    addIssue(issues, {
      code: "INVALID_PACKAGE_MANAGER",
      severity: "error",
      path: "project.packageManager",
      message: "Package manager inválido.",
    });
  }
}

function validateComponents(
  selected: unknown,
  resolved: unknown,
  issues: PlanValidationIssue[],
): void {
  if (!Array.isArray(selected)) {
    addIssue(issues, {
      code: "INVALID_COMPONENT_REFERENCE",
      severity: "error",
      path: "selectedComponents",
      message: "selectedComponents deve ser um array.",
    });
  }

  if (!Array.isArray(resolved)) {
    addIssue(issues, {
      code: "INVALID_COMPONENT",
      severity: "error",
      path: "resolvedComponents",
      message: "resolvedComponents deve ser um array.",
    });
  }

  if (!Array.isArray(selected) || !Array.isArray(resolved)) {
    return;
  }

  const selectedKeys = new Set<string>();
  const resolvedKeys = new Set<string>();
  const validComponents = new Map<
    string,
    {
      kind: string;
      id: string;
      dependencies: Array<{ kind: string; id: string }>;
    }
  >();

  for (let index = 0; index < selected.length; index += 1) {
    const reference = ComponentReferenceSchema.safeParse(
      selected[index],
    );

    if (!reference.success) {
      addIssue(issues, {
        code: "INVALID_COMPONENT_REFERENCE",
        severity: "error",
        path: `selectedComponents.${index}`,
        message: "Referência de componente inválida.",
      });

      continue;
    }

    const key = componentKey(
      reference.data.kind,
      reference.data.id,
    );

    if (selectedKeys.has(key)) {
      addIssue(issues, {
        code: "DUPLICATE_SELECTED_COMPONENT",
        severity: "error",
        path: `selectedComponents.${index}`,
        message: `O componente "${key}" foi selecionado mais de uma vez.`,
      });
    }

    selectedKeys.add(key);
  }

  for (let index = 0; index < resolved.length; index += 1) {
    const component = ComponentManifestSchema.safeParse(
      resolved[index],
    );

    if (!component.success) {
      addIssue(issues, {
        code: "INVALID_COMPONENT",
        severity: "error",
        path: `resolvedComponents.${index}`,
        message: "Manifesto de componente inválido.",
      });

      continue;
    }

    const key = componentKey(
      component.data.kind,
      component.data.id,
    );

    if (resolvedKeys.has(key)) {
      addIssue(issues, {
        code: "DUPLICATE_RESOLVED_COMPONENT",
        severity: "error",
        path: `resolvedComponents.${index}`,
        message: `O componente "${key}" aparece mais de uma vez na resolução.`,
      });
    }

    resolvedKeys.add(key);

    validComponents.set(key, {
      kind: component.data.kind,
      id: component.data.id,
      dependencies: component.data.dependencies,
    });
  }

  for (const key of selectedKeys) {
    if (!resolvedKeys.has(key)) {
      addIssue(issues, {
        code: "MISSING_SELECTED_COMPONENT",
        severity: "error",
        path: "resolvedComponents",
        message: `O componente selecionado "${key}" não foi resolvido.`,
      });
    }
  }

  for (const [key, component] of validComponents) {
    for (const dependency of component.dependencies) {
      const dependencyKey = componentKey(
        dependency.kind,
        dependency.id,
      );

      if (!resolvedKeys.has(dependencyKey)) {
        addIssue(issues, {
          code: "MISSING_COMPONENT_DEPENDENCY",
          severity: "error",
          path: `resolvedComponents.${key}.dependencies`,
          message:
            `O componente "${key}" depende de "${dependencyKey}", ` +
            "mas essa dependência não está resolvida.",
        });
      }
    }
  }

  // Verifica se todos os componentes resolvidos fazem parte
  // do fechamento de dependências dos componentes selecionados.
  const reachable = new Set<string>();
  const pending = [...selectedKeys];

  while (pending.length > 0) {
    const key = pending.pop();

    if (!key || reachable.has(key)) {
      continue;
    }

    reachable.add(key);

    const component = validComponents.get(key);

    if (!component) {
      continue;
    }

    for (const dependency of component.dependencies) {
      pending.push(
        componentKey(dependency.kind, dependency.id),
      );
    }
  }

  for (const key of resolvedKeys) {
    if (!reachable.has(key)) {
      addIssue(issues, {
        code: "UNREFERENCED_RESOLVED_COMPONENT",
        severity: "error",
        path: "resolvedComponents",
        message:
          `O componente "${key}" foi resolvido, mas não pertence ` +
          "à cadeia de dependências dos componentes selecionados.",
      });
    }
  }
}

function validateDependencyGroup(
  value: unknown,
  groupName: string,
  operationIndex: number,
  issues: PlanValidationIssue[],
): Record<string, string> | undefined {
  if (!isRecord(value)) {
    addIssue(issues, {
      code: "INVALID_OPERATION",
      severity: "error",
      path: `operations.${operationIndex}.${groupName}`,
      message: `O campo "${groupName}" deve ser um objeto.`,
    });

    return undefined;
  }

  const result: Record<string, string> = {};

  for (const [packageName, version] of Object.entries(value)) {
    if (!PACKAGE_NAME_PATTERN.test(packageName)) {
      addIssue(issues, {
        code: "INVALID_PACKAGE_NAME",
        severity: "error",
        path: `operations.${operationIndex}.${groupName}.${packageName}`,
        message: `Nome de pacote inválido: "${packageName}".`,
      });
    }

    if (
      typeof version !== "string" ||
      !version.trim()
    ) {
      addIssue(issues, {
        code: "INVALID_PACKAGE_VERSION",
        severity: "error",
        path: `operations.${operationIndex}.${groupName}.${packageName}`,
        message:
          `A versão da dependência "${packageName}" ` +
          "deve ser uma string não vazia.",
      });

      continue;
    }

    result[packageName] = version;
  }

  return result;
}

function validateOperations(
  operations: unknown,
  projectPackageManager: unknown,
  issues: PlanValidationIssue[],
): void {
  if (!Array.isArray(operations)) {
    addIssue(issues, {
      code: "INVALID_OPERATION",
      severity: "error",
      path: "operations",
      message: "operations deve ser um array.",
    });

    return;
  }

  const filePaths = new Set<string>();
  const installOperations: number[] = [];

  const productionDependencies = new Map<string, string>();
  const developmentDependencies = new Map<string, string>();

  for (let index = 0; index < operations.length; index += 1) {
    const operation = operations[index];

    if (!isRecord(operation) || typeof operation.type !== "string") {
      addIssue(issues, {
        code: "INVALID_OPERATION",
        severity: "error",
        path: `operations.${index}`,
        message: "Operação inválida ou sem tipo definido.",
      });

      continue;
    }

    if (operation.type === "write-file") {
      if (
        typeof operation.path !== "string" ||
        typeof operation.content !== "string"
      ) {
        addIssue(issues, {
          code: "INVALID_OPERATION",
          severity: "error",
          path: `operations.${index}`,
          message:
            "A operação write-file exige path e content como strings.",
        });

        continue;
      }

      const normalizedPath = normalizeRelativePath(operation.path);

      if (!normalizedPath) {
        addIssue(issues, {
          code: "UNSAFE_FILE_PATH",
          severity: "error",
          path: `operations.${index}.path`,
          message:
            `Caminho inválido ou inseguro: "${operation.path}".`,
        });

        continue;
      }

      if (filePaths.has(normalizedPath)) {
        addIssue(issues, {
          code: "DUPLICATE_FILE_OPERATION",
          severity: "error",
          path: `operations.${index}.path`,
          message:
            `O arquivo "${normalizedPath}" aparece em mais de ` +
            "uma operação write-file.",
        });
      }

      filePaths.add(normalizedPath);
      continue;
    }

    if (operation.type === "install-dependencies") {
      installOperations.push(index);

      if (
        typeof operation.packageManager !== "string" ||
        !PACKAGE_MANAGERS.has(operation.packageManager)
      ) {
        addIssue(issues, {
          code: "INVALID_PACKAGE_MANAGER",
          severity: "error",
          path: `operations.${index}.packageManager`,
          message: "Package manager inválido na operação de instalação.",
        });
      } else if (
        typeof projectPackageManager === "string" &&
        operation.packageManager !== projectPackageManager
      ) {
        addIssue(issues, {
          code: "INVALID_PACKAGE_MANAGER",
          severity: "error",
          path: `operations.${index}.packageManager`,
          message:
            "O package manager da operação difere do package manager do projeto.",
        });
      }

      const dependencies = validateDependencyGroup(
        operation.dependencies,
        "dependencies",
        index,
        issues,
      );

      const devDependencies = validateDependencyGroup(
        operation.devDependencies,
        "devDependencies",
        index,
        issues,
      );

      if (dependencies) {
        for (const [name, version] of Object.entries(dependencies)) {
          if (productionDependencies.has(name)) {
            addIssue(issues, {
              code: "INVALID_OPERATION",
              severity: "error",
              path: `operations.${index}.dependencies.${name}`,
              message:
                `A dependência "${name}" foi declarada em mais ` +
                "de uma operação de instalação.",
            });
          }

          productionDependencies.set(name, version);
        }
      }

      if (devDependencies) {
        for (const [name, version] of Object.entries(devDependencies)) {
          if (developmentDependencies.has(name)) {
            addIssue(issues, {
              code: "INVALID_OPERATION",
              severity: "error",
              path: `operations.${index}.devDependencies.${name}`,
              message:
                `A dependência "${name}" foi declarada em mais ` +
                "de uma operação de instalação.",
            });
          }

          developmentDependencies.set(name, version);
        }
      }

      continue;
    }

    addIssue(issues, {
      code: "INVALID_OPERATION",
      severity: "error",
      path: `operations.${index}.type`,
      message: `Tipo de operação desconhecido: "${operation.type}".`,
    });
  }

  if (installOperations.length > 1) {
    addIssue(issues, {
      code: "DUPLICATE_INSTALL_OPERATION",
      severity: "error",
      path: "operations",
      message:
        "O plano deve possuir no máximo uma operação de instalação de dependências.",
    });
  }

  for (const [name, productionVersion] of productionDependencies) {
    const developmentVersion = developmentDependencies.get(name);

    if (developmentVersion === undefined) {
      continue;
    }

    addIssue(issues, {
      code: "DEPENDENCY_GROUP_COLLISION",
      severity: productionVersion === developmentVersion
        ? "warning"
        : "error",
      path: "operations",
      message:
        `A dependência "${name}" aparece em dependencies ` +
        `(${productionVersion}) e devDependencies (${developmentVersion}).`,
    });
  }

  if (installOperations.length === 1) {
    const index = installOperations[0];
    const operation = operations[index];

    if (isRecord(operation)) {
      const productionCount = isRecord(operation.dependencies)
        ? Object.keys(operation.dependencies).length
        : 0;

      const developmentCount = isRecord(operation.devDependencies)
        ? Object.keys(operation.devDependencies).length
        : 0;

      if (productionCount + developmentCount === 0) {
        addIssue(issues, {
          code: "EMPTY_INSTALL_OPERATION",
          severity: "warning",
          path: `operations.${index}`,
          message:
            "A operação de instalação não contém dependências.",
        });
      }
    }
  }
}

export function validateExecutionPlan(
  input: unknown,
): PlanValidationResult {
  const errors: PlanValidationIssue[] = [];
  const warnings: PlanValidationIssue[] = [];

  if (!isRecord(input)) {
    return {
      valid: false,
      errors: [
        {
          code: "INVALID_PLAN",
          severity: "error",
          path: "",
          message: "O plano de execução deve ser um objeto.",
        },
      ],
      warnings,
    };
  }

  if (input.planVersion !== 1) {
    addIssue(errors, {
      code: "INVALID_PLAN_VERSION",
      severity: "error",
      path: "planVersion",
      message: "Versão de plano não suportada. Esperado: 1.",
    });
  }

  validateProject(input.project, errors);

  const projectPackageManager = isRecord(input.project)
    ? input.project.packageManager
    : undefined;

  validateComponents(
    input.selectedComponents,
    input.resolvedComponents,
    errors,
  );

  validateOperations(
    input.operations,
    projectPackageManager,
    errors,
  );

  for (const issue of errors) {
    if (issue.severity === "warning") {
      warnings.push(issue);
    }
  }

  const actualErrors = errors.filter(
    (issue) => issue.severity === "error",
  );

  return {
    valid: actualErrors.length === 0,
    errors: actualErrors,
    warnings,
  };
}
