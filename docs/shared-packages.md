# Shared Packages — Fase 4

A Fase 4 adiciona cinco pacotes ao catálogo do VL-stack.

| Pacote | Responsabilidade | Fronteira |
|---|---|---|
| `core` | schemas, tipos e regras puras | independente de framework |
| `db` | PostgreSQL, Drizzle e migrations | somente server |
| `auth` | Better Auth | entradas server/web/mobile |
| `notifications` | Web Push e Expo Push Tokens | envio no backend |
| `ui` | componentes compartilhados | entradas web e mobile |

## Seleção

Os pacotes são selecionados por `packages` no `ProjectConfig`. Dependências npm são consolidadas pelo Planner em uma operação `install-dependencies`; conflitos de versões permanecem explícitos.

## Limites arquiteturais

- `core` não importa infraestrutura nem UI.
- `db` não deve ser importado em código cliente.
- `auth/server` mantém segredos no backend; clientes web/mobile não recebem `BETTER_AUTH_SECRET`.
- `notifications/web` é backend-only. O app mobile registra seu Expo Push Token no backend.
- `ui/web` e `ui/mobile` são entradas distintas para impedir mistura de React DOM e React Native.

## Escopo desta fase

Os pacotes entregam uma base inicial de código, manifests e documentação. A integração efetiva de Better Auth com o adapter Drizzle, o fluxo completo de Expo Push e os catálogos shadcn/react-native-reusables devem ser concluídos e validados nas fases de integração, não presumidos como prontos apenas pela presença dos pontos de entrada.
