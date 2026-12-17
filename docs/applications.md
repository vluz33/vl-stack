# VL-stack Applications

Phase 3 adds four selectable components to the catalog:

- `application:web`
- `application:manager`
- `application:mobile`
- `application:backend`

Each component generates its own directory under `apps/`, containing a `package.json`, README, TypeScript configuration, and entry point.

Web and Manager use TanStack Start. Mobile uses Expo Router and React Native. Backend uses Elysia.

Dependencies remain declared in each application's `package.json` instead of being promoted to the root `package.json`.

Root workspace composition, shared packages, and global scripts will be integrated during the preset and CLI phases.

Select application IDs through the `applications` property in `vl.config.ts`.

Example:

    applications: ["web", "manager", "mobile", "backend"]
