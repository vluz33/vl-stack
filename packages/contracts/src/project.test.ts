import { describe, expect, it } from "vitest";
import { ProjectConfigSchema } from "./project";

describe("ProjectConfigSchema", () => {
  it("deve aceitar uma configuração válida", () => {
    const result = ProjectConfigSchema.safeParse({
      project: {
        name: "resolveae",
        scope: "@resolveae",
      },
      applications: ["web", "backend"],
    });

    expect(result.success).toBe(true);

    if (result.success) {
      expect(result.data.packageManager).toBe("pnpm");
      expect(result.data.packages).toEqual([]);
    }
  });

  it("deve rejeitar identificadores duplicados", () => {
    const result = ProjectConfigSchema.safeParse({
      project: {
        name: "resolveae",
        scope: "@resolveae",
      },
      applications: ["web", "web"],
    });

    expect(result.success).toBe(false);
  });

  it("deve rejeitar um scope inválido", () => {
    const result = ProjectConfigSchema.safeParse({
      project: {
        name: "resolveae",
        scope: "resolveae",
      },
    });

    expect(result.success).toBe(false);
  });
});
