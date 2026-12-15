import {
  ProjectConfigSchema,
  type ProjectConfig,
} from "@vl-stack/contracts";

export function validateConfig(input: unknown): ProjectConfig {
  const result = ProjectConfigSchema.safeParse(input);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => {
        const path = issue.path.join(".");
        return `  - ${path || "config"}: ${issue.message}`;
      })
      .join("\n");

    throw new Error(
      `Configuração do VL Stack inválida:\n${details}`,
    );
  }

  return result.data;
}
