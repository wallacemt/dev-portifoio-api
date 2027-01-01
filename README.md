# API do portfólio de Wallace Santana

API de [wallacedev.com.br](https://wallacedev.com.br), em `api.wallacedev.com.br`. Serve o conteúdo do [site](https://github.com/wallacemt/dev-portifolio) em 8 idiomas, o painel do dono, os contatos, a rádio ao vivo e um servidor MCP.

## Tecnologias

TypeScript, Express 5, Prisma 6 com MongoDB, Redis e Zod. Pacotes, testes e execução com [Bun](https://bun.sh).

## Rodar

### API e painel com dados fictícios

Com as dependências já instaladas e o Docker local ligado, execute no backend:

```powershell
Copy-Item .env.local.example .env.local
bun --no-env-file run local:up
bun --no-env-file run local:seed --cenario cheio
bun --no-env-file run local:dev
```

Nesta máquina o Docker fica no WSL: rode `local:up` e `local:down` de dentro do WSL, e os demais comandos no Windows. Mantenha um terminal do WSL aberto enquanto usa o ambiente: sem sessão aberta, o WSL desliga a distribuição, e o MongoDB junto.

Use `--no-env-file` também no comando externo do Bun para evitar o carregamento automático do ambiente padrão. O seed recria o banco `portfolio_local`. Os cenários são `cheio` (padrão), `vazio` (só o dono) e `em-dia` (conteúdo sem pendências). Para aplicar apenas o schema, use `bun --no-env-file run local:db`.

Em outro terminal, rode `bun --no-env-file run local:ops` para simular Portainer e Alertmanager (variáveis `CMS_*` e `ALERTMANAGER_URL`). No frontend, aponte a URL da API para `http://localhost:8081`, copie a chave pública do Turnstile de `.env.local.example` e suba o site em `http://localhost:3000`. Entre em `/owner` com `LOCAL_OWNER_EMAIL` e `LOCAL_OWNER_PASSWORD` do mesmo arquivo; a palavra secreta pedida no login é `LOCAL_OWNER_SECRET_WORD`.

Para parar MongoDB e Redis e guardar os dados, use `bun --no-env-file run local:down`.

### Configuração manual

```bash
bun install
cp .env.example .env     # preencha os valores
bun run db:generate
bun run dev              # http://localhost:8081
bun run worker           # traduções; exige REDIS_URL
bun run test
```

`bun run db` aplica o schema no banco de `DATABASE_URL`. Confira para onde ela aponta antes de rodar.

A rádio precisa do `ffmpeg` instalado. As demais integrações são opcionais: sem a credencial, só aquele recurso fica desligado.

## Documentação

- Rotas: Swagger em `/docs`, a partir dos arquivos de `src/docs/`
- [Guia de desenvolvimento](AGENTS.md): estrutura, convenções e armadilhas
- [Servidor MCP](docs/mcp.md)
- [Listas do admin](docs/owner-list-api.md)
- [Arquitetura da tradução](docs/blueprints/The-Blueprint-001.md)

## Publicação

Um pull request gera a imagem `wallacestm/portifolio-backend:PR-<número>`, e a `main` gera a `latest`, que vai para produção sozinha. A API e o worker usam a mesma imagem, com comandos diferentes. Uma versão nova no `package.json` também cria a tag e a release.
