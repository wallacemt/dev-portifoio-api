# AGENTS.md

API do portfólio (o site fica em outro repositório, `dev-portifolio`). Este guia traz o que não é óbvio lendo o código. Para o resto, veja [Documentação](#documentação).

## Stack

- TypeScript, Express e Prisma com **MongoDB**.
- **Bun** instala, roda e testa. O build (`tsc`) gera `dist/`, também executado com Bun.
- Redis para cache e para o contador de cota da tradução.
- Zod na validação.
- Biome (com `ultracite`) no lint e na formatação.

## Onde fica cada coisa

| Caminho | Conteúdo |
| --- | --- |
| `src/app.ts` | Entrada da API e registro das rotas |
| `src/worker-entry.ts` | Entrada do worker: tradução e expurgo diário de leads |
| `src/env.ts` | Variáveis de ambiente, validadas ao iniciar |
| `src/controllers/` | Rotas (`routerPublic` e `routerPrivate`) |
| `src/services/` | Regras de negócio e integrações externas |
| `src/repository/` | Acesso ao banco nos domínios antigos; os novos usam o Prisma no service |
| `src/validations/`, `src/types/` | Schemas e tipos por domínio |
| `src/translation/` | Fila e aplicação das traduções |
| `src/i18n/` | Textos fixos da interface, em 8 idiomas |
| `src/mcp/` | Servidor MCP: ferramentas e cobertura das rotas |
| `src/docs/` | OpenAPI em YAML, publicada em `/docs` |
| `prisma/schema.prisma` | Modelos do banco |

Os testes ficam ao lado do arquivo testado (`nome.test.ts`).

## Comandos

```bash
bun install --frozen-lockfile
bunx prisma generate          # exige DATABASE_URL definida, mas não conecta
bun run dev                   # também aplica correções de lint
bunx tsc --noEmit             # tipos
bun test                      # tudo
bun test src/services/x.test.ts
bunx biome lint <arquivos>
bun run build
bun run worker
```

`bun run db` aplica o schema no banco de `DATABASE_URL`. Confira para onde ela aponta antes de rodar.

## Convenções

- **Erros:** lance `Exception(mensagem, status)`. O controller captura e responde com `errorFilter`. Mensagens em português.
- **Autorização:** rota privada usa `AuthPolice`. Confira também se o registro pertence a `req.userId`.
- **Variável nova:** entra em `src/env.ts` e em `.env.example`. As opcionais usam `optionalText`, porque o Portainer envia texto vazio quando não há valor. Integração sem credencial fica desligada, sem derrubar a API.
- **Operações:** `GET /operations/private/overview` lê a infraestrutura (hoje o Portainer, por `CMS_API_URL`, `CMS_API_KEY` e `CMS_ENVIRONMENT_ID`) e o Alertmanager quando configurados. `stackName`, `containerNames` e `healthUrl` ficam nas rotas privadas de projetos.
- **Traduções com falha:** `GET /translations/private` e `POST /translations/private/retry` alimentam a tela do painel. Item sem texto traduzível não entra na fila. O `lastError` guarda só o código do motivo (`quota`, `not_configured`, `invalid_response`, `unavailable`).
- **Projeto ignorado** (`ignoreAttention`): sai dos avisos do painel. Grave só por `PUT /projects/private/:id/attention`, que não muda `lastUpdate`, captura nem tradução; nunca sai nas rotas públicas.
- **Preço dos serviços:** em português vale o preço em reais; nos outros idiomas, `priceMinUsd`/`priceMaxUsd`, próprios e não convertidos (sem os dois, fica em reais). Banco já existente: `bun run src/prisma/fillServiceUsdPrices.ts` só simula; `--aplicar` grava.
- **Cache:** use `cachedJson`. Redis fora do ar nunca pode derrubar uma leitura.
- **Texto fixo da interface:** a chave precisa existir nos 8 arquivos de `src/i18n/`; um teste compara todos com `pt.json`.
- **Conteúdo do banco:** é escrito em português. Ao salvar, chame `enqueueTranslation`; ao ler, `applyTranslations`.
- **Rota privada nova:** precisa de uma ferramenta MCP ou de um motivo para não ter, em `src/mcp/coverage.ts`. O passo a passo está em `docs/mcp.md`.
- **Rota nova ou alterada:** atualize o YAML em `src/docs/`.
- **Arquivos** em `camelCase`.
- **Segredos e dados pessoais:** nunca em log, mensagem de erro ou URL. Token de API externa vai no cabeçalho.

## Armadilhas

- Sem `prisma generate`, a checagem de tipos e boa parte dos testes falham com erros que não parecem ter relação.
- Os testes de `processPendingBatch` e `QuotaManager` falham sem Redis. Antes de culpar sua mudança, compare com a branch sem ela.
- O único lockfile é o `bun.lock`. Mudou uma dependência? Rode `bun install` e inclua-o no commit, senão a imagem não monta.
- A imagem só leva `dependencies`. Pacote usado em produção não pode ficar em `devDependencies`, e o Dockerfile apaga do Prisma os motores de outros bancos.
- O lint não bloqueia o CI, e já existem avisos antigos. Rode nos arquivos que alterou e não aumente a lista.
- O worker não inicia sem `REDIS_URL`: a cota diária é dividida com a API.
- Trocar o token do Instagram por um de outra conta não basta: `instagramService.ts` fixa o id da conta. O @ pode mudar sem quebrar a leitura.

## Deploy

- Pull request gera a imagem `wallacestm/portifolio-backend:PR-<número>`; push na `main` gera `latest`.
- Uma versão nova em `package.json`, ao chegar na `main`, cria sozinha a tag, a release e a imagem versionada.
- A API e o worker usam a mesma imagem, com comandos diferentes.
- Quando o site depende de uma rota nova, publique a API primeiro.

## Documentação

- [Arquitetura da tradução](docs/blueprints/The-Blueprint-001.md)
- [Servidor MCP](docs/mcp.md)
- [Rádio](docs/radio.md)
- [Listas do admin](docs/owner-list-api.md)
