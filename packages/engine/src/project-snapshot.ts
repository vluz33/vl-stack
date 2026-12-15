import {
  lstat,
  readFile,
  realpath,
} from "node:fs/promises";
import path from "node:path";

import type {
  ExecutionPlan,
  ProjectSnapshot,
} from "./types";

function normalizeRelativePath(filePath: string): string {
  if (!filePath.trim()) {
    throw new Error("O caminho do arquivo não pode ser vazio.");
  }

  const normalized = filePath.replace(/\\/g, "/");

  if (
    normalized.startsWith("/") ||
    /^[a-zA-Z]:/.test(normalized)
  ) {
    throw new Error(
      `Caminho absoluto não permitido: "${filePath}".`,
    );
  }

  const segments = normalized.split("/").filter(Boolean);

  if (
    segments.length === 0 ||
    segments.some((segment) => segment === "..")
  ) {
    throw new Error(
      `Caminho inseguro ou inválido: "${filePath}".`,
    );
  }

  const result = segments
    .filter((segment) => segment !== ".")
    .join("/");

  if (!result) {
    throw new Error(
      `Caminho de arquivo inválido: "${filePath}".`,
    );
  }

  return result;
}

function isInsideRoot(root: string, target: string): boolean {
  const relative = path.relative(root, target);

  return (
    relative === "" ||
    (
      relative !== ".." &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative)
    )
  );
}

async function readSafeFile(
  root: string,
  relativePath: string,
): Promise<string | undefined> {
  const normalizedPath = normalizeRelativePath(relativePath);
  const segments = normalizedPath.split("/");

  let currentPath = root;

  for (let index = 0; index < segments.length; index += 1) {
    currentPath = path.join(currentPath, segments[index]);

    if (!isInsideRoot(root, currentPath)) {
      throw new Error(
        `Tentativa de acessar arquivo fora do projeto: "${relativePath}".`,
      );
    }

    let stats;

    try {
      stats = await lstat(currentPath);
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return undefined;
      }

      throw error;
    }

    if (stats.isSymbolicLink()) {
      throw new Error(
        `Link simbólico não permitido no caminho "${relativePath}".`,
      );
    }

    const isLastSegment = index === segments.length - 1;

    if (!isLastSegment && !stats.isDirectory()) {
      throw new Error(
        `Um diretório esperado não é válido no caminho "${relativePath}".`,
      );
    }

    if (isLastSegment && !stats.isFile()) {
      throw new Error(
        `O caminho "${relativePath}" existe, mas não é um arquivo regular.`,
      );
    }
  }

  return readFile(currentPath, "utf8");
}

function parseDependencyGroup(
  packageJson: Record<string, unknown>,
  group: "dependencies" | "devDependencies",
): Record<string, string> {
  const value = packageJson[group];

  if (value === undefined) {
    return {};
  }

  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new Error(
      `O campo "${group}" do package.json deve ser um objeto.`,
    );
  }

  const result: Record<string, string> = {};

  for (const [name, version] of Object.entries(value)) {
    if (typeof version !== "string") {
      throw new Error(
        `Versão inválida para a dependência "${name}" em "${group}".`,
      );
    }

    result[name] = version;
  }

  return result;
}

async function readPackageJson(
  root: string,
): Promise<{
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
}> {
  const content = await readSafeFile(root, "package.json");

  if (content === undefined) {
    return {
      dependencies: {},
      devDependencies: {},
    };
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(
      'O arquivo "package.json" existe, mas contém JSON inválido.',
    );
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed)
  ) {
    throw new Error(
      'O conteúdo de "package.json" deve ser um objeto JSON.',
    );
  }

  const packageJson = parsed as Record<string, unknown>;

  return {
    dependencies: parseDependencyGroup(
      packageJson,
      "dependencies",
    ),
    devDependencies: parseDependencyGroup(
      packageJson,
      "devDependencies",
    ),
  };
}

export async function readProjectSnapshot(
  projectRoot: string,
  plan: ExecutionPlan,
): Promise<ProjectSnapshot> {
  const absoluteRoot = path.resolve(projectRoot);

  let canonicalRoot: string;

  try {
    canonicalRoot = await realpath(absoluteRoot);
  } catch (error) {
    throw new Error(
      `Não foi possível acessar a raiz do projeto "${absoluteRoot}".`,
      { cause: error },
    );
  }

  const rootStats = await lstat(canonicalRoot);

  if (!rootStats.isDirectory()) {
    throw new Error(
      `A raiz do projeto não é um diretório: "${canonicalRoot}".`,
    );
  }

  const packageData = await readPackageJson(canonicalRoot);

  const files: Record<string, string> = {};

  for (const operation of plan.operations) {
    if (operation.type !== "write-file") {
      continue;
    }

    const normalizedPath = normalizeRelativePath(operation.path);

    if (files[normalizedPath] !== undefined) {
      continue;
    }

    const content = await readSafeFile(
      canonicalRoot,
      normalizedPath,
    );

    if (content !== undefined) {
      files[normalizedPath] = content;
    }
  }

  return {
    files,
    dependencies: packageData.dependencies,
    devDependencies: packageData.devDependencies,
  };
}
