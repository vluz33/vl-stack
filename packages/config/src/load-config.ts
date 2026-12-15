import { createJiti } from "jiti";
import { resolve } from "node:path";

import type { ProjectConfig } from "@vl-stack/contracts";

import { validateConfig } from "./validate-config";

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

export async function loadConfig(
  filePath = "vl.config.ts",
  cwd = process.cwd(),
): Promise<ProjectConfig> {
  const absolutePath = resolve(cwd, filePath);

  const jiti = createJiti(import.meta.url);

  const imported = await jiti.import(absolutePath);

  const rawConfig =
    isRecord(imported) && "default" in imported
      ? imported.default
      : imported;

  return validateConfig(rawConfig);
}
