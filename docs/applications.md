# Applications do VL-stack

A Fase 3 adiciona quatro componentes selecionáveis no catálogo: `application:web`, `application:manager`, `application:mobile` e `application:backend`.

Cada componente gera seu próprio diretório em `apps/`, com `package.json`, README, configuração TypeScript e ponto de entrada. Web e Manager usam TanStack Start; Mobile usa Expo Router/React Native; Backend usa Elysia.

As dependências permanecem declaradas no `package.json` da aplicação, sem serem promovidas ao `package.json` raiz. A composição do workspace raiz, os pacotes compartilhados e os scripts globais serão integrados nas fases de preset/CLI.

Selecione os IDs em `applications` no `vl.config.ts`. Exemplo: `applications: ["web", "manager", "mobile", "backend"]`.
