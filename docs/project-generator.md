# Fase 2 — Project Generator

## Objetivo

Oferecer uma API de geração de projeto que conecte o catálogo e o Planner ao fluxo transacional já existente no Engine, sem duplicar mecanismos de execução.

## API pública

### `prepareProject(input)`

- Recebe `EngineInput` (raiz, configuração validada e Registry).
- Cria o `ExecutionPlan` usando o Planner.
- Retorna o plano e um resumo quantitativo.
- Não cria diretórios, arquivos, journals nem executa package managers.
- Pode ser usada para preview, revisão e aprovação na CLI.

### `generateProject(input, options?)`

- Prepara o plano pela mesma função `prepareProject`.
- Encaminha o plano para `runExecutionPlan`.
- Retorna plano, resumo e resultado transacional.
- Mantém preflight, detecção de conflitos, lock, journal, rollback e recuperação sob responsabilidade dos módulos existentes.
- A chamada é a fronteira explícita de autorização para executar as operações.

## Resumo retornado

| Campo | Significado |
|---|---|
| `selectedComponents` | Quantidade de referências escolhidas na configuração |
| `resolvedComponents` | Quantidade de manifests após resolução de dependências |
| `files` | Quantidade de operações `write-file` |
| `dependencies` | Dependências de produção consolidadas |
| `devDependencies` | Dependências de desenvolvimento consolidadas |

## Segurança e limites

- O gerador não implementa um segundo mecanismo de escrita ou rollback.
- `prepareProject` é livre de efeitos colaterais.
- `generateProject` não ignora o preflight nem o lock do Runner.
- Não há execução de scripts arbitrários vindos dos manifests.
- Templates continuam usando exclusivamente os tokens documentados na Fase 1.
- A confirmação interativa e o preview de terminal ficam para a Fase 6 (CLI Create).

## Testes

`project-generator.test.ts` verifica que a preparação não escreve arquivos e que a geração encaminha o plano ao Runner e materializa o arquivo esperado usando o fluxo transacional.
