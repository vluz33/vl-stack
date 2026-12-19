# Shared Packages — Phase 4

Phase 4 adds five packages to the VL-stack catalog.

| Package         | Responsibility                          | Boundary                             |
| --------------- | --------------------------------------- | ------------------------------------ |
| `core`          | Schemas, types, and pure business rules | Framework-independent                |
| `db`            | PostgreSQL, Drizzle, and migrations     | Server-only                          |
| `auth`          | Better Auth                             | Server/web/mobile entry points       |
| `notifications` | Web Push and Expo Push Tokens           | Backend delivery                     |
| `ui`            | Shared components                       | Separate web and mobile entry points |

## Selection

Packages are selected through the `packages` property in `ProjectConfig`.

NPM dependencies are consolidated by the Planner into an `install-dependencies` operation. Version conflicts remain explicit.

## Architectural Boundaries

- `core` must not import infrastructure or UI.
- `db` must not be imported into client-side code.
- `auth/server` keeps secrets on the backend. Web and mobile clients must never receive `BETTER_AUTH_SECRET`.
- `notifications/web` is backend-only. The mobile application registers its Expo Push Token with the backend.
- `ui/web` and `ui/mobile` are separate entry points to prevent React DOM and React Native dependencies from being mixed.

## Phase Scope

The packages provide an initial foundation of source code, manifests, and documentation.

The actual integration of Better Auth with the Drizzle adapter, the complete Expo Push workflow, and the shadcn/react-native-reusables catalogs must be completed and validated during the integration phases.

Their presence as entry points must not be interpreted as proof that these integrations are already complete.
