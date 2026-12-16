# Catálogo de templates

## Objetivo

A Fase 1 introduz a descrição declarativa dos arquivos que cada componente do catálogo fornece. O manifesto continua sendo a unidade de composição: aplicações, pacotes, receitas e presets podem declarar dependências e uma lista `files`.

## Formato do manifesto

```json
{
  "schemaVersion": 1,
  "kind": "application",
  "id": "web",
  "name": "Web",
  "version": "1.0.0",
  "description": "Aplicação web",
  "files": [
    {
      "path": "apps/web/README.md",
      "content": "# {{project.name}}\n\n{{project.description}}"
    }
  ]
}
```

`files` é opcional e assume `[]` quando omitido, preservando a compatibilidade com os manifestos anteriores. Cada entrada contém apenas `path` e `content`.

## Variáveis suportadas

A renderização é intencionalmente restrita e não executa JavaScript, funções, filtros ou expressões:

| Token | Valor |
|---|---|
| `{{project.name}}` | Nome do projeto |
| `{{project.scope}}` | Escopo do projeto |
| `{{project.description}}` | Descrição ou string vazia |
| `{{project.packageManager}}` | Gerenciador escolhido (`pnpm`, `npm`, `yarn` ou `bun`) |

Tokens desconhecidos e expressões não resolvidas interrompem a criação do plano com erro explícito. Valores são substituídos como texto literal.

## Segurança e determinismo

- Caminhos são relativos à raiz do projeto.
- Caminhos absolutos, caminhos Windows, segmentos `.`/`..` e segmentos vazios são rejeitados.
- Dois componentes não podem declarar o mesmo caminho no mesmo plano, mesmo que o conteúdo seja igual.
- A ordem dos arquivos acompanha a ordem de resolução dos componentes e a ordem declarada no manifesto.
- O Planner apenas transforma os templates em operações `write-file`; escrita, preflight, journal, lock e rollback continuam sob responsabilidade do Engine existente.
- A operação de instalação de dependências permanece no plano e é adicionada depois das operações de escrita.

## Limites desta fase

Esta fase estabelece o contrato e a geração de operações. Não adiciona ainda templates completos de TanStack Start, Expo, Elysia ou dos pacotes compartilhados. Esses templates serão introduzidos nas próximas fases usando este contrato, com seus próprios README e testes.
