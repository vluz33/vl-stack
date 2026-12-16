# @vl-stack/engine

Motor de planejamento e execução de projetos gerados pelo VL-stack.

## Responsabilidades

- Resolver componentes declarados na configuração por meio do Registry.
- Consolidar dependências e detectar conflitos de versões.
- Converter arquivos declarados nos manifestos em operações `write-file`.
- Validar planos, detectar conflitos no projeto de destino e executar preflight.
- Executar operações com lock, journal, persistência, rollback e recuperação.

## Templates do catálogo

O campo opcional `files` de cada manifesto aceita uma lista de `{ "path", "content" }`. O Planner renderiza os tokens `{{project.name}}`, `{{project.scope}}`, `{{project.description}}` e `{{project.packageManager}}`. Não há avaliação de código ou interpolação dinâmica.

Caminhos absolutos, caminhos Windows, segmentos vazios, `.` e `..` são rejeitados. Colisões entre caminhos declarados por componentes diferentes também interrompem o planejamento. Consulte [`docs/catalog-templates.md`](../../docs/catalog-templates.md) para o contrato completo.

## Integração com a execução

O Planner não escreve diretamente no disco. Ele produz operações `write-file`, que seguem pelo fluxo já existente de validação, preflight, journal e `File Writer`. Isso mantém o planejamento separado dos efeitos colaterais e permite que a execução continue usando os mecanismos de segurança e recuperação do Engine.

## Desenvolvimento

Na raiz do monorepo:

```bash
pnpm --filter @vl-stack/engine typecheck
pnpm --filter @vl-stack/engine test
```
