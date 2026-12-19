# VL-stack — Future Development Roadmap

This document records planned improvements for future versions of VL-stack. These items are development goals, not claims about features currently implemented.

# 1. Functional, Preconfigured Packages

## Goal

Generated packages should provide usable initial implementations instead of only directories, placeholder files, or dependency declarations.

Each package should include its baseline configuration, implementation, integrations, environment variables, scripts, tests, and usage documentation.

## 1.1 Authentication — @vl-stack/auth

Implement a functional Better Auth integration with:

- Email and password authentication.
- Email verification.
- Two-factor authentication (2FA).
- Password recovery.
- Password changes.
- Configurable social login providers.
- Session management and security defaults.
- Environment variable examples and documentation.
- Integration with generated backend, web, manager, and mobile applications.

The implementation must be configurable and must not hardcode provider credentials or deployment-specific settings.

## 1.2 Database — @vl-stack/db

Provide a ready-to-use Drizzle ORM and PostgreSQL foundation with:

- Database client and connection configuration.
- Better Auth schema tables and required relations.
- Appropriate indexes and constraints.
- Migration configuration and scripts.
- Separation between authentication and application-specific schemas where appropriate.
- Integration with the authentication package.

Generated authentication tables must match the Better Auth configuration and version used by the project.

## 1.3 Email Delivery

Create a shared email delivery foundation using Nodemailer:

- SMTP transport configured through environment variables.
- Centralized email service.
- Reusable email templates.
- Email verification messages.
- Password recovery messages.
- Security and account notification messages.
- Error handling and logging.
- Development-friendly configuration and documentation.

Email delivery should be reusable by authentication and other packages without duplicating SMTP configuration.

## 1.4 Other Shared Packages

Review every package in the catalog and provide a useful baseline implementation.

Each generated package should include, where applicable:

- Working default configuration.
- Defined initial architecture and public API.
- Required integrations with other packages.
- Environment variable examples.
- Useful scripts and commands.
- Basic tests.
- README explaining purpose, setup, configuration, usage, and extension points.

Avoid generating packages that appear complete but contain only placeholders or nonfunctional examples.

## 1.5 Dependency and Generation Behavior

- Model package dependencies and initialization requirements explicitly.
- Ensure dependent packages are initialized in a valid order.
- Avoid duplicated configuration across packages.
- Keep generated implementations customizable.
- Validate that selected packages work together in supported presets.
- Add integration tests that exercise generated projects, not only individual templates.

### Acceptance Criteria

- Selecting a package generates a usable baseline implementation.
- Required configuration and environment variables are documented.
- Package integrations are wired together consistently.
- Generated code passes relevant type checks and tests.
- A representative generated project can be installed and started by following its documentation.

---

# 2. Package Manager Abstraction

## Goal

Make VL-stack independent of a single package manager, allowing each generated project to use a supported package manager without changing the Planner or the overall generation workflow.

The current development and validation workflow uses pnpm. Keep pnpm as the established development baseline until another migration is explicitly planned.

Supporting additional package managers for generated projects does not require migrating the VL-stack repository itself.

## 2.1 Package Manager Adapter Interface

Introduce a package manager abstraction in the Engine.

The interface should cover the operations required by project generation and future CLI commands:

- Installing dependencies.
- Adding and removing dependencies.
- Running package scripts.
- Executing binaries.
- Handling workspace commands.
- Resolving the appropriate lockfile and workspace configuration.

The Planner should describe the required operation. The selected adapter should translate it into package-manager-specific commands and files.

## 2.2 Initial Adapters

Implement and validate adapters in stages:

1. PnpmAdapter — preserve and formalize current behavior.
2. BunAdapter — add Bun support.
3. NpmAdapter — consider as a broadly available alternative.
4. YarnAdapter — consider as a later extension.

Do not assume package managers are interchangeable command aliases. Each adapter must account for its workspace format, lockfile, dependency installation behavior, and command semantics.

## 2.3 Workspace and Lockfile Generation

Generate the appropriate workspace configuration for the selected package manager.

| Concern                 | pnpm                | Bun                        | npm                        | Yarn                       |
| ----------------------- | ------------------- | -------------------------- | -------------------------- | -------------------------- |
| Workspace configuration | pnpm-workspace.yaml | workspaces in package.json | workspaces in package.json | workspaces in package.json |
| Lockfile                | pnpm-lock.yaml      | bun.lock                   | package-lock.json          | yarn.lock                  |
| Install command         | pnpm install        | bun install                | npm install                | yarn install               |

The generated root manifest should declare the selected package manager appropriately when supported.

Do not generate competing lockfiles by default.

## 2.4 CLI Integration

- Preserve the existing --package-manager option.
- Validate the requested package manager.
- Provide a sensible default when none is specified.
- Report a clear error when the selected package manager is unavailable.
- Ensure dry-run output describes the commands and files that would be produced.
- Keep package manager selection independent for each generated project.

Example:

```bash
vl create my-project --package-manager bun
```

## 2.5 Testing and Compatibility

For every adapter:

- Unit-test command construction and workspace configuration.
- Test dependency installation in a generated project.
- Test a representative fullstack preset.
- Verify lockfile creation and workspace discovery.
- Verify scripts and executable resolution.
- Document known compatibility limitations.

### Acceptance Criteria

- The Planner remains package-manager agnostic.
- Package-manager-specific behavior is isolated in adapters.
- A project can be generated and installed with each officially supported adapter.
- Existing pnpm generation behavior remains covered by regression tests.
- Documentation clearly identifies supported versions and limitations.

---

# 3. Suggested Implementation Order

1. Audit generated packages and identify placeholders, missing integrations, and incomplete configurations.
2. Define package initialization contracts and dependency ordering.
3. Implement Better Auth and database integration.
4. Implement the shared Nodemailer email foundation.
5. Complete baseline implementations for the remaining catalog packages.
6. Add generated-project integration tests.
7. Introduce the package manager adapter interface.
8. Extract current pnpm behavior into PnpmAdapter.
9. Implement and validate BunAdapter.
10. Evaluate npm and Yarn adapters based on demand.

---

# 4. Guiding Principles

- **Usable by default:** generated packages should be functional starting points.
- **Explicit integration:** dependencies between packages should be represented and validated.
- **No hidden infrastructure:** generated projects should not depend on unrequested external services.
- **Configurable:** credentials, providers, and deployment-specific values must come from configuration.
- **Test generated output:** validate real generated projects in addition to unit-testing the generator.
- **Package-manager independence:** generation logic should not be coupled to one package manager.
- **Incremental compatibility:** new capabilities must not silently break existing pnpm-based projects.
