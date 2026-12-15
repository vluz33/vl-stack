import type { ProjectConfigInput } from "@vl-stack/contracts";

export function defineConfig<T extends ProjectConfigInput>(
  config: T,
): T {
  return config;
}
