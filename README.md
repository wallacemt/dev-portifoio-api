# API do portfólio de Wallace Santana

API de [wallacedev.com.br](https://wallacedev.com.br), em `api.wallacedev.com.br`. Serve o conteúdo do [site](https://github.com/wallacemt/dev-portifolio) em 8 idiomas, o painel do dono, os contatos, a rádio ao vivo e um servidor MCP.

## Tecnologias

TypeScript, Express 5, Prisma 6 com MongoDB, Redis e Zod. Pacotes, testes e execução com [Bun](https://bun.sh).

## Rodar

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
- [Rádio](docs/radio.md)
- [Listas do admin](docs/owner-list-api.md)
- [Arquitetura da tradução](docs/blueprints/The-Blueprint-001.md)

## Publicação

Um pull request gera a imagem `wallacestm/portifolio-backend:PR-<número>`, e a `main` gera a `latest`, que vai para produção sozinha. A API e o worker usam a mesma imagem, com comandos diferentes. Uma versão nova no `package.json` também cria a tag e a release.
