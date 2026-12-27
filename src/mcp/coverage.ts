/**
 * O que cada rota privada da API vira no MCP: o nome da ferramenta, ou o motivo
 * de não ter uma. `coverage.test.ts` falha se uma rota nova não estiver aqui.
 * Passo a passo para criar ferramentas: docs/mcp.md.
 */
type Coverage = { tool: string } | { skip: string };

const tool = (name: string): Coverage => ({ tool: name });
const skip = (reason: string): Coverage => ({ skip: reason });

const DELETION = skip("Exclusão só no painel admin");
const CREDENTIAL = skip("Credenciais e tokens só no painel admin");
const INFRA = skip("Não é uma função do dono");

export const MCP_COVERAGE: Record<string, Coverage> = {
  "Analytics GET /dashboard": tool("get_site_metrics"),
  "Analytics GET /summary": tool("get_site_summary"),
  "Analytics GET /realtime": tool("get_site_summary"),

  "Auth POST /register": CREDENTIAL,
  "Auth POST /login": CREDENTIAL,
  "Auth GET /": INFRA,

  "Badge POST /create": tool("create_badge"),
  "Badge PUT /:id/update": tool("update_badge"),
  "Badge DELETE /:id/delete": DELETION,

  "Briefing GET /": tool("list_briefings"),
  "Briefing GET /:date": tool("list_briefings"),

  "Certification POST /create": tool("create_certification"),
  "Certification PUT /:id/update": tool("update_certification"),
  "Certification DELETE /:id/delete": DELETION,

  "Experience GET /": tool("list_experiences"),
  "Experience POST /create": tool("create_experience"),
  "Experience PUT /:id/update": tool("update_experience"),
  "Experience DELETE /:id/delete": DELETION,

  "Formation POST /create": tool("create_formation"),
  "Formation PUT /:id/update": tool("update_formation"),
  "Formation POST /:id/conclude": tool("update_formation"),
  "Formation DELETE /:id/delete": DELETION,

  "Interest GET /": tool("list_interests"),
  "Interest POST /create": tool("create_interest"),
  "Interest PUT /reorder": tool("reorder_interests"),
  "Interest PUT /:id/update": tool("update_interest"),
  "Interest DELETE /:id/delete": DELETION,

  "Lead GET /": tool("list_leads"),
  "Lead GET /stats": tool("get_lead_stats"),
  "Lead GET /:id": tool("get_lead"),
  "Lead PUT /:id/status": tool("update_lead_status"),
  "Lead PUT /:id/retain": skip("Guardar dados pessoais por mais tempo é decisão do dono (ADR-09)"),
  "Lead POST /:id/resend-notification": skip("Reenvio de e-mail só no painel admin"),
  "Lead DELETE /by-email": DELETION,
  "Lead DELETE /:id/delete": DELETION,

  "Mcp POST /": INFRA,

  "McpToken GET /": CREDENTIAL,
  "McpToken POST /create": CREDENTIAL,
  "McpToken DELETE /:id/delete": CREDENTIAL,

  "Owner PUT /update": tool("update_profile"),
  "Owner POST /set-secret-word": CREDENTIAL,
  "Owner GET /analysis": tool("get_overview"),
  "Owner GET /overview": tool("get_overview"),
  "Owner GET /project-visits": tool("get_project_visits"),
  "Owner GET /pricing": tool("get_pricing"),
  "Owner PUT /pricing": tool("update_pricing"),
  "Owner PUT /pricing/reviewed": tool("confirm_pricing"),
  "Owner GET /ai-config": skip("Modelo de tradução só no painel admin"),
  "Owner PATCH /ai-config": skip("Modelo de tradução só no painel admin"),

  "Portrait GET /": tool("list_portraits"),
  "Portrait POST /create": tool("create_portrait"),
  "Portrait PUT /reorder": tool("reorder_portraits"),
  "Portrait PUT /:id/update": tool("update_portrait"),
  "Portrait DELETE /:id/delete": DELETION,

  "Project POST /create": tool("create_project"),
  "Project PUT /:id/update": tool("update_project"),
  "Project DELETE /:id/delete": DELETION,
  "Project PUT /:id/handle-activate": tool("set_project_visibility"),
  "Project GET /github/repos": tool("list_github_repos"),
  "Project GET /github/readme": tool("get_github_repo"),
  "Project GET /github/suggest": tool("get_github_repo"),
  "Project GET /umami/websites": tool("list_umami_websites"),
  "Project GET /:id": tool("get_project"),
  "Project PUT /:id/umami": tool("configure_project_umami"),
  "Project GET /:id/metrics": tool("get_project_metrics"),
  "Project POST /:id/capture": tool("capture_project_screens"),

  "Radio GET /": tool("list_radio_tracks"),
  "Radio PUT /on-air": skip("Pôr a rádio no ar é decisão do dono"),
  "Radio POST /tracks/create": skip("Envio de arquivo de áudio só no painel admin"),
  "Radio GET /tracks/:id/audio": skip("Prévia de áudio só no painel admin"),
  "Radio PUT /tracks/:id/update": tool("update_radio_track"),
  "Radio DELETE /tracks/:id/delete": DELETION,
  "Radio GET /announcer": skip("Falas do locutor são geridas no painel"),
  "Radio POST /announcer/create": skip("Falas do locutor são geridas no painel"),
  "Radio PUT /announcer/:id/update": skip("Falas do locutor são geridas no painel"),
  "Radio PUT /announcer/:id/audio/:voice": skip("Envio de arquivo de áudio só no painel admin"),
  "Radio GET /announcer/:id/audio/:voice": skip("Prévia de áudio só no painel admin"),
  "Radio DELETE /announcer/:id/delete": DELETION,
  "Radio GET /sync": skip("Escolha de artistas do agente fica no painel admin"),
  "Radio PUT /sync/rules": skip("O que vai ao ar é escolha do dono, no painel"),
  "Radio PUT /sync/missing": skip("Remover o que sumiu da pasta é decisão do dono"),
  "Radio PUT /sync/removed": skip("O que vai ao ar é escolha do dono, no painel"),
  "Radio POST /sync/token": skip("Credencial do agente: só no painel"),
  "Radio DELETE /sync/token": skip("Credencial do agente: só no painel"),

  "Review GET /": skip("Avaliações trazem dados de outras pessoas; ficam no painel admin"),
  "Review PUT /:id/status": skip("Publicar o recado de alguém é decisão do dono"),
  "Review DELETE /:id/delete": DELETION,

  "Skill POST /create": tool("create_skill"),
  "Skill PUT /:id/update": tool("update_skill"),
  "Skill DELETE /:id/delete": DELETION,

  "Status GET /": INFRA,

  "Upload POST /single": tool("upload_image"),
  "Upload POST /multiple": tool("upload_image"),
  "Upload DELETE /delete": DELETION,
};
