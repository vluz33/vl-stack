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

## Project Generator

O Engine expõe duas funções de alto nível para o fluxo de geração:

- `prepareProject(input)`: resolve os componentes, compõe os templates, consolida dependências e retorna `plan` + `summary`. Não escreve arquivos nem executa comandos; é apropriada para preview e aprovação na CLI.
- `generateProject(input, options)`: prepara o mesmo plano e o encaminha ao `runExecutionPlan`, preservando preflight, lock, journal, rollback e recuperação. Chamar esta função representa a autorização explícita para executar o plano.

O resumo informa componentes selecionados/resolvidos, arquivos e dependências de produção/desenvolvimento. A geração continua limitada aos arquivos declarados pelos manifests e às operações suportadas pelo ExecutionPlan.

### Exemplo

```ts
import { loadRegistry } from "@vl-stack/registry";
import { prepareProject, generateProject } from "@vl-stack/engine";

const registry = await loadRegistry("./catalog");
const input = { projectRoot: "/caminho/do/projeto", config, registry };

// Preview sem efeitos colaterais.
const preview = prepareProject(input);
console.log(preview.summary, preview.plan);

// Após a aprovação do usuário, executar:
const result = await generateProject(input);
console.log(result.execution.status);
```

