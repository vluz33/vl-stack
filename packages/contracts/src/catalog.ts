import { z } from "zod";

export const ComponentKindSchema = z.enum([
  "application",
  "package",
  "recipe",
  "preset",
]);

export type ComponentKind = z.infer<typeof ComponentKindSchema>;

export const ComponentReferenceSchema = z
  .object({
    kind: ComponentKindSchema,
    id: z
      .string()
      .min(1)
      .regex(/^[a-z0-9][a-z0-9-]*$/),
  })
  .strict();

export type ComponentReference = z.infer<typeof ComponentReferenceSchema>;

export const ComponentFileSchema = z
  .object({
    path: z.string().min(1),
    content: z.string(),
  })
  .strict();

export type ComponentFile = z.infer<typeof ComponentFileSchema>;

export const ComponentManifestSchema = z
  .object({
    schemaVersion: z.literal(1).default(1),
    kind: ComponentKindSchema,
    id: z
      .string()
      .min(1)
      .regex(/^[a-z0-9][a-z0-9-]*$/),
    name: z.string().min(1),
    version: z
      .string()
      .regex(
        /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/,
        "Use uma versão no formato semântico, como 1.0.0",
      ),
    description: z.string().min(1),
    files: z.array(ComponentFileSchema).default([]),
    dependencies: z.array(ComponentReferenceSchema).default([]),
    packageDependencies: z.record(z.string(), z.string()).default({}),
    devPackageDependencies: z.record(z.string(), z.string()).default({}),
  })
  .strict();

export type ComponentManifest = z.infer<typeof ComponentManifestSchema>;
