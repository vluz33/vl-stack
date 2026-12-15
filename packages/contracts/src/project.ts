import { z } from "zod";

const IdentifierSchema = z
  .string()
  .min(1, "O identificador não pode estar vazio")
  .regex(
    /^[a-z0-9][a-z0-9-]*$/,
    "Use letras minúsculas, números e hífens",
  );

export const ProjectMetadataSchema = z.object({
  name: z.string().min(1),
  scope: z
    .string()
    .regex(
      /^@[a-z0-9][a-z0-9._-]*$/,
      "O scope deve ser um identificador npm válido",
    ),
  description: z.string().optional(),
});

export const ProjectConfigSchema = z.object({
  schemaVersion: z.literal(1).default(1),
  project: ProjectMetadataSchema,
  packageManager: z
    .enum(["pnpm", "npm", "yarn", "bun"])
    .default("pnpm"),
  applications: z
    .array(IdentifierSchema)
    .default([])
    .refine(
      (items) => new Set(items).size === items.length,
      "Existem aplicações duplicadas",
    ),
  packages: z
    .array(IdentifierSchema)
    .default([])
    .refine(
      (items) => new Set(items).size === items.length,
      "Existem pacotes duplicados",
    ),
  recipes: z
    .array(IdentifierSchema)
    .default([])
    .refine(
      (items) => new Set(items).size === items.length,
      "Existem receitas duplicadas",
    ),
  presets: z
    .array(IdentifierSchema)
    .default([])
    .refine(
      (items) => new Set(items).size === items.length,
      "Existem presets duplicados",
    ),
  technologies: z.record(z.string(), z.string()).default({}),
  features: z.record(z.string(), z.boolean()).default({}),
});

export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;
export type ProjectConfigInput = z.input<typeof ProjectConfigSchema>;
