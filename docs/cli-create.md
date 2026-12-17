# CLI Create

A CLI do VL-stack permite consultar informações sobre a ferramenta e criar novos projetos a partir dos componentes disponíveis no catálogo.

## Requisitos

- Node.js 22 ou compatível com o alvo configurado no pacote da CLI.
- pnpm instalado.
- Dependências do monorepo instaladas com `pnpm install`.
- Catálogo do VL-stack disponível no repositório.

## Comandos

### vl info

Exibe informações básicas sobre a CLI e o projeto VL-stack.

Exemplo:

    vl info

### vl create

Cria um projeto novo usando um preset do catálogo.

    vl create <name> [options]

Argumentos:

| Argumento | Descrição |
|---|---|
| name | Nome do diretório/projeto a ser criado. |

Opções:

| Opção | Descrição |
|---|---|
| -d, --description <text> | Descrição do projeto. |
| -s, --scope <scope> | Scope dos pacotes do monorepo. |
| -p, --preset <preset> | Preset do catálogo. |
| --dir <path> | Diretório de destino. |
| --package-manager <manager> | Gerenciador de pacotes. |
| --dry-run | Prepara e apresenta o plano sem gravar arquivos. |
| -y, --yes | Não solicita confirmação interativa, quando aplicável. |

Exemplo básico:

    vl create minha-plataforma

Exemplo completo:

    vl create minha-plataforma \
      --description "Plataforma fullstack" \
      --scope @minha-plataforma \
      --preset fullstack \
      --dir ./projetos/minha-plataforma \
      --package-manager pnpm

Simulação:

    vl create minha-plataforma \
      --preset fullstack \
      --dir ./projetos/minha-plataforma \
      --dry-run

O modo dry-run resolve os componentes e prepara o plano de execução, mas não deve criar o diretório de destino nem gravar arquivos.

## Fluxo de criação

1. Lê os argumentos e opções informados.
2. Valida os metadados com os schemas de @vl-stack/contracts.
3. Carrega o catálogo de componentes.
4. Resolve o preset e seus componentes relacionados.
5. Chama prepareProject para construir o plano e apresentar um resumo.
6. Se dry-run estiver ativo, encerra após apresentar o plano.
7. Caso contrário, chama generateProject, que executa o plano por meio do Execution Runner.
8. Após a execução ser concluída com sucesso, inicializa um repositório Git no diretório gerado com git init.

A CLI não deve duplicar as regras de planejamento ou execução do Engine. A resolução de componentes e a geração do plano pertencem ao Engine; a CLI é responsável pela interface de linha de comando, validação de entrada e apresentação dos resultados.

## Segurança e consistência

A geração utiliza o fluxo transacional já implementado no Engine. Isso mantém as verificações de preflight, detecção de conflitos, lock, journal, rollback e mecanismos de recuperação sob responsabilidade do Execution Runner.

Antes de executar a criação:

- Confirme o diretório de destino.
- Verifique se o preset escolhido é o esperado.
- Confira os componentes e arquivos que serão adicionados.
- Evite executar sobre um diretório com arquivos importantes sem antes fazer backup.

A inicialização do Git ocorre somente depois que a geração retorna com status de conclusão bem-sucedida. Se a geração falhar, a CLI não deve tratar o projeto como criado com sucesso.

## Scope de pacotes

O scope é utilizado para nomear os pacotes do workspace. O schema atual aceita um identificador iniciado por @, seguido por letras minúsculas, números, ponto, sublinhado ou hífen.

Exemplo válido:

    --scope @minha-plataforma

O formato @empresa/projeto não é aceito pelo schema atual. Use um único identificador de scope.

## Testes e validação

A partir da raiz do monorepo:

    pnpm install
    pnpm --filter @vl-stack/cli test
    pnpm --filter @vl-stack/cli typecheck
    pnpm --filter @vl-stack/cli build

Para executar a suíte de testes de todos os workspaces:

    pnpm test

Se o script test da raiz encaminhar argumentos diretamente para os workspaces, prefira o comando filtrado para executar apenas os testes da CLI.

## Diagnóstico

### Catálogo não encontrado

Verifique se o comando está sendo executado dentro de uma cópia completa do repositório e se o diretório catalog/ existe na raiz.

### Componente ou preset desconhecido

Confira os manifestos disponíveis em catalog/. O identificador passado em --preset precisa corresponder a um preset registrado.

### Diretório de destino já contém arquivos

Não sobrescreva arquivos importantes sem revisar o conflito. Escolha outro diretório ou faça backup antes de tentar novamente.

### git init não foi executado

Verifique se o Git está instalado e disponível no PATH. A inicialização do repositório ocorre após a geração ser concluída.

## Limitações

- A CLI depende do catálogo local do VL-stack.
- Os componentes disponíveis são limitados aos manifestos presentes no catálogo.
- O dry-run prepara e exibe o plano; não valida a instalação final das dependências do projeto gerado.
- A CLI não substitui a execução dos testes e a validação do projeto gerado.
