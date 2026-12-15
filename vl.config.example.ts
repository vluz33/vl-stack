import { defineConfig } from "@vl-stack/config";

export default defineConfig({
  project: {
    name: "meu-projeto",
    scope: "@meu-projeto",
    description: "Projeto criado com VL Stack",
  },

  packageManager: "pnpm",

  applications: [
    "web",
    "mobile",
    "manager",
    "backend",
  ],

  packages: [
    "core",
    "contracts",
    "db",
    "auth",
    "ui-web",
    "ui-mobile",
  ],

  technologies: {
    database: "postgresql",
    orm: "drizzle",
    authentication: "better-auth",
    validation: "zod",
    queries: "tanstack-query",
  },

  features: {
    pwa: true,
    docker: true,
    testing: true,
  },
});
