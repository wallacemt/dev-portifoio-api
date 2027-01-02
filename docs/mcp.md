# Servidor MCP

Permite que um modelo de IA use o portfólio: consultar dados, montar resumos,
cadastrar projetos e ler os contatos recebidos. As ferramentas chamam os mesmos
services das rotas do admin, então valem as mesmas validações, e a tradução
continua automática.

- [Conectar](#conectar)
- [Permissões](#permissões)
- [Exemplos de uso](#exemplos-de-uso)
- [Ferramentas](#ferramentas)
- [O que fica de fora](#o-que-fica-de-fora)
- [Rota nova: como criar a ferramenta](#rota-nova-como-criar-a-ferramenta)

## Conectar

1. No admin, abra **Integração com IA** (`/owner/integrations`).
2. Crie um token para cada cliente e copie o valor; ele aparece uma única vez.
3. Configure o cliente. No Claude Code:

   ```bash
   claude mcp add --transport http portfolio https://api.wallacedev.com.br/mcp \
     --header "Authorization: Bearer SEU_TOKEN"
   ```

   Outros clientes:

   ```json
   {
     "mcpServers": {
       "portfolio": {
         "type": "http",
         "url": "https://api.wallacedev.com.br/mcp",
         "headers": { "Authorization": "Bearer SEU_TOKEN" }
       }
     }
   }
   ```

O cliente precisa aceitar HTTP com cabeçalho de autorização. Os que só usam
login OAuth não conectam.

## Permissões

| Token | O que enxerga |
|---|---|
| Leitura | Consultas |
| Leitura e escrita | Consultas, criação e edição |
| + Contatos | Ferramentas de contatos (mudar a situação exige também escrita) |

A permissão de contatos vem desligada, e tokens antigos continuam sem ela. Com
ela ligada, nome, e-mail, telefone e mensagem de quem escreveu passam pelo
provedor do modelo de IA. Use validade curta, revogue o que não usa e confira
se o aviso de privacidade do site cobre esse compartilhamento.

## Exemplos de uso

Há dois comandos prontos. No Claude Code:

- `/mcp__portfolio__resumo`: pendências, visitantes e contatos novos.
- `/mcp__portfolio__novo-projeto usuario/repositorio`: do repositório ao projeto
  completo, com rascunho para você aprovar antes de publicar.

Pedidos livres também funcionam:

- "Chegou algum contato novo esta semana? Rascunhe uma resposta para cada um."
- "Compare os acessos do portfólio neste mês com o mês passado."
- "Adicione a certificação X, emitida em 10/12/2026, com este link."
- "Oculte o projeto Y e atualize a descrição do Z."
- "Quais traduções falharam?"

## Ferramentas

### Resumos e métricas

| Ferramenta | Para quê |
|---|---|
| `get_overview` | Pendências: contatos novos (só o total), projetos incompletos, traduções, prazos |
| `get_site_summary` | Visitantes agora, hoje, em 7 e em 30 dias |
| `get_site_metrics` | Métricas do portfólio em um período |
| `get_project_visits` | Visitantes de cada projeto em 30 dias |
| `get_project_metrics` | Métricas de um projeto em um período |
| `get_translation_status` | Andamento das traduções |
| `list_briefings` | Briefings diários |

### Projetos

| Ferramenta | Para quê |
|---|---|
| `list_projects`, `get_project` | Consultar |
| `list_github_repos`, `get_github_repo` | Juntar dados de um repositório público |
| `create_project`, `update_project` | Criar e editar |
| `set_project_visibility` | Mostrar ou ocultar no portfólio |
| `set_project_attention` | Tirar um projeto dos avisos do painel, ou voltar a avisar |
| `capture_project_screens` | Fotografar o app publicado e atualizar capa ou galeria; ou refazer a imagem da landing |
| `upload_image` | Copiar uma imagem pública para o portfólio |
| `list_umami_websites`, `configure_project_umami` | Ligar as métricas do projeto |

### Perfil e conteúdo

| Ferramenta | Para quê |
|---|---|
| `get_profile`, `update_profile` | Perfil e topo da landing |
| `list_skills`, `create_skill`, `update_skill` | Skills |
| `list_formations`, `create_formation`, `update_formation` | Formações |
| `list_certifications`, `create_certification`, `update_certification` | Certificações |
| `list_badges`, `create_badge`, `update_badge` | Badges |
| `list_experiences`, `create_experience`, `update_experience` | Linha do tempo |
| `list_interests`, `create_interest`, `update_interest`, `reorder_interests` | Além do código |
| `list_portraits`, `create_portrait`, `update_portrait`, `reorder_portraits` | Fotos da seção "metade código, metade música" |
| `list_radio_tracks`, `update_radio_track` | Músicas da rádio: ver a lista e corrigir título e artista |
| `get_pricing`, `update_pricing`, `confirm_pricing` | Faixas de orçamento do formulário |

### Contatos (permissão própria)

| Ferramenta | Para quê |
|---|---|
| `get_lead_stats` | Totais por situação |
| `list_leads` | Lista com assunto, trecho de até 140 caracteres, busca e filtros |
| `get_lead` | Contato completo |
| `update_lead_status` | Marcar como não lido, visto, respondido ou arquivado |
| `update_lead_status_batch` | Aplicar a mesma situação a até 50 contatos e receber o resultado de cada ID |

As duas ferramentas de status exigem escrita e permissão de contatos. `new` limpa a data de leitura. `replied` só registra a resposta. No lote, o retorno segue a ordem dos IDs enviados e cada falha tem seu próprio status.

## O que fica de fora

- **Exclusões**, inclusive de contatos: um erro do modelo não teria volta.
- **E-mail, senha, palavra secreta e tokens**: o modelo não pode ampliar o
  próprio acesso.
- **Pôr a rádio no ar, enviar e remover músicas**: só no painel admin.
- **Artistas liberados para o agente da pasta e o token dele**: só no painel admin.
- **Prazo de guarda dos contatos**: decisão do dono, registrada no admin.
- **Modelo de IA das traduções**: configuração do sistema.
- **Reprocessar traduções com falha** (`POST /translations/private/retry`): é
  feito na tela Traduções do painel. O andamento sai em `get_translation_status`.
- **Sino do painel** (`GET /owner/private/notifications`): a lista serve ao
  painel, que guarda os itens vistos no aparelho. O MCP usa `get_overview`.
- **Panorama de operações** (`GET /operations/private/overview`): a leitura de
  stacks, containers e alertas da infraestrutura fica no painel admin.
- **Arquivos do seu computador**: o MCP recebe imagens por URL pública. Para um
  arquivo local, use o admin.
- **Avaliações de colegas e clientes**: são dados de outras pessoas, e publicar
  o recado de alguém é decisão do dono.
- **Serviços da landing**: ainda não há rota de edição na API.

O motivo de cada rota está em `src/mcp/coverage.ts`.

## Rota nova: como criar a ferramenta

Toda rota privada precisa de uma ferramenta ou de um motivo para não ter. O
teste de cobertura lê as rotas dos controllers e falha se faltar uma.

Exemplo: a rota `PUT /projects/private/:id/pin`, que fixa um projeto no topo.

1. **Service primeiro.** A regra fica no service, e a rota REST já o usa. A
   ferramenta não tem regra própria.
2. **Ferramenta** em `src/mcp/server.ts`:

   ```ts
   tool(
     "pin_project",
     {
       title: "Fixar um projeto no topo",
       description: "Só um projeto fica fixado; o anterior é solto.",
       input: z.object({ id: objectId }),
       write: true,
     },
     ({ id }) => projects.pin(id, ownerId)
   );
   ```

   - `write: true` em tudo que altera dados: sem isso, um token de leitura usaria
     a ferramenta.
   - `openWorld: true` se ela acessa sites de terceiros.
   - Reaproveite o schema zod da rota. Datas chegam como texto: use
     `z.coerce.date()`.
   - Use o `ownerId` do token e confira se o registro é do dono.
   - A `description` diz ao modelo quando usar e o que não é óbvio.
   - Dados de contatos ficam dentro do bloco `if (canReadLeads)`.
   - Para criar e editar uma entidade nova, use `crud(...)`, que gera as duas
     ferramentas.
3. **Cobertura** em `src/mcp/coverage.ts`:

   ```ts
   "Project PUT /:id/pin": tool("pin_project"),
   // ou, se não deve existir no MCP:
   "Project PUT /:id/pin": skip("Motivo"),
   ```

4. **Guia:** acrescente a ferramenta às tabelas acima; o teste também confere.
5. **Teste:** `bun test src/mcp`. Para experimentar com a API local, rode
   `bunx @modelcontextprotocol/inspector`, escolha Streamable HTTP e informe
   `http://localhost:<PORT>/mcp` com o cabeçalho `Authorization`.
