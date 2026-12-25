import { env } from '../env';
import { getUiTexts } from '../i18n';
import type { DecryptedLead } from '../repository/leadRepository';
import type { Email } from './resendClient';

/** Primeiro nome só com letras: um nome não pode levar link nem texto de terceiros para o e-mail. */
const FIRST_NAME = /^\p{L}[\p{L}\p{M}'’-]{0,39}$/u;
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const SPACES = /\s+/g;
const HTML_CHARS = /[&<>"']/g;
const HTTP_URL = /^https?:\/\//i;

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const escapeHtml = (value: string) =>
  value.replace(HTML_CHARS, (char) => ENTITIES[char] as string);
const oneLine = (value: string, max: number) =>
  value.replace(SPACES, ' ').trim().slice(0, max);

export const isEmailAddress = (value: string) => EMAIL.test(value);

const LABELS: Record<string, string> = {
  idea: 'Só a ideia',
  partial: 'Parcialmente pronto',
  live: 'Já está no ar',
  urgent: 'Urgente',
  '1m': 'Até 1 mês',
  '1to3m': 'De 1 a 3 meses',
  flexible: 'Flexível',
  react_next: 'React / Next.js',
  node: 'Node.js',
  java_spring: 'Java / Spring',
  go: 'Go',
  flutter: 'Flutter',
  wordpress: 'WordPress',
  no_preference: 'Sem preferência',
  other: 'Outro',
  payments: 'Pagamentos',
  email: 'E-mail',
  whatsapp: 'WhatsApp',
  ai: 'IA',
  erp_crm: 'ERP / CRM',
  social_login: 'Login social',
  yes: 'Sim',
  no: 'Não',
  unknown: 'Não sabe',
  design: 'Design',
  requirements: 'Requisitos',
  references: 'Referências',
};
const label = (value: string | null) => value && (LABELS[value] ?? value);
const list = (values: string[], other: string | null) =>
  [...values.filter((value) => !(value === 'other' && other)).map(label), other]
    .filter(Boolean)
    .join(', ');

function budget({ budgetSnapshot, budgetRange }: DecryptedLead) {
  if (!budgetSnapshot) return label(budgetRange);
  const { currency, min, max } = budgetSnapshot;
  const money = (value: number) =>
    value.toLocaleString('pt-BR', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    });
  if (min === null) return max === null ? null : `Até ${money(max)}`;
  return max === null
    ? `Acima de ${money(min)}`
    : `${money(min)} a ${money(max)}`;
}

function details(lead: DecryptedLead): [string, string][] {
  const rows: [string, string | null | undefined][] = [
    ['Nome', lead.name],
    ['E-mail', lead.email],
    ['Telefone', lead.phone],
    ['Prefere resposta por', label(lead.preferredChannel)],
    ['Empresa', lead.company],
    ['Idioma', lead.language.toUpperCase()],
    ['Serviço', lead.serviceOther ?? lead.serviceTitle],
    ['Descrição', lead.description],
    ['Vaga', lead.jobUrl],
    ['Mensagem', lead.message],
    ['Estágio', label(lead.stage)],
    ['Prazo', label(lead.deadline)],
    ['Orçamento', budget(lead)],
    ['Tecnologias', list(lead.techs, lead.techsOther)],
    ['Integrações', list(lead.integrations, lead.integrationsOther)],
    ['Infraestrutura', label(lead.hasInfra)],
    ['Materiais', list(lead.materials, null)],
    ['Link', lead.materialsUrl],
    ['Observações', lead.notes],
    [
      'Antispam',
      lead.spamCheck === 'passed'
        ? null
        : 'Não verificado: a proteção contra robôs estava fora do ar',
    ],
  ];
  return rows.filter((row): row is [string, string] => Boolean(row[1]));
}

/**
 * Casca dos e-mails: faixa pintada com a marca e marca-d'água bem clara no corpo.
 * As imagens são do site (`public/email/`); trocou a arte, suba o `v` para não vir a antiga do cache. Sem elas, sobram o nome no topo e o texto.
 */
const page = (language: string, content: string) => {
  const art = `${env.SITE_URL}/email`;
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;padding:0;background:#efe8f7"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#efe8f7"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fffdf9;border-radius:16px;overflow:hidden"><tr><td bgcolor="#1a0838" style="background:#1a0838;color:#fbf3e8;font:700 28px/1.2 Georgia,serif;text-align:center"><a href="${env.SITE_URL}" style="color:#fbf3e8;text-decoration:none"><img src="${art}/cabecalho.jpg?v=1" width="600" alt="Wallace.Dev" style="display:block;width:100%;height:auto;border:0"></a></td></tr><tr><td background="${art}/marca-dagua.png?v=1" style="padding:32px 28px;background:#fffdf9 url('${art}/marca-dagua.png?v=1') no-repeat right bottom;background-size:300px auto;color:#1a0838;font:16px/1.6 Arial,sans-serif">${content}</td></tr></table></td></tr></table></body></html>`;
};
const paragraph = (text: string) =>
  `<p style="margin:0 0 16px">${escapeHtml(text)}</p>`;

const button = (href: string, text: string, primary: boolean) =>
  `<a href="${escapeHtml(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:11px 20px;border-radius:10px;border:1px solid ${primary ? '#ffb865' : '#cbb8e0'};${primary ? 'background:#ffb865;' : ''}color:#1a0838;font-weight:700;text-decoration:none">${escapeHtml(text)}</a>`;

/** Aviso ao dono, com tudo o que a pessoa preencheu. Responder a ele responde à pessoa. */
export function ownerEmail(
  lead: DecryptedLead,
  to: string,
  extra = false
): Email {
  const rows = details(lead);
  const kind = lead.kind === 'project' ? 'projeto' : 'vaga';
  const title = extra
    ? 'Detalhes adicionados ao contato'
    : `Novo contato: ${kind}`;
  const inbox = `${env.SITE_URL}/owner/leads`;
  const cells = rows
    .map(
      ([name, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#5f4d75;vertical-align:top">${name}</td><td style="padding:6px 0;white-space:pre-wrap;word-break:break-word">${escapeHtml(value)}</td></tr>`
    )
    .join('');
  return {
    from: env.MAIL_FROM_LEADS,
    to,
    subject: `${title}, de ${oneLine(lead.name, 60)}`,
    ...(isEmailAddress(lead.email) && { reply_to: lead.email }),
    headers: { 'X-Priority': '1 (Highest)', Importance: 'high' },
    html: page(
      'pt-BR',
      `<h1 style="margin:0 0 16px;font:700 24px/1.3 Georgia,serif">${title}</h1><table style="border-collapse:collapse;font-size:15px">${cells}</table><p style="margin:24px 0 0">${button(inbox, 'Abrir no painel', true)}</p>`
    ),
    text: `${title}\n\n${rows.map(([name, value]) => `${name}: ${value}`).join('\n')}\n\nPainel: ${inbox}`,
    tags: [{ name: 'category', value: extra ? 'lead_details' : 'lead_owner' }],
  };
}

export interface OwnerContact {
  name: string;
  responseTimeHours: number | null;
  cvLinkPT: string | null;
  cvLinkEN: string | null;
}

type Texts = Record<string, string>;

/** Agradecimento a quem escreveu: texto fixo no idioma da pessoa. Do que ela digitou, só o primeiro nome. */
export function confirmationEmail(
  lead: DecryptedLead,
  owner: OwnerContact,
  replyTo: string
): Email {
  const { confirmation } = getUiTexts('email', lead.language) as {
    confirmation: Texts & { project: Texts; recruiter: Texts };
  };
  const texts =
    lead.kind === 'recruiter' ? confirmation.recruiter : confirmation.project;
  const [first = ''] = lead.name.trim().split(SPACES);
  const greeting = FIRST_NAME.test(first)
    ? confirmation.greeting?.replace('{name}', () => first)
    : confirmation.greetingPlain;
  const reply = owner.responseTimeHours
    ? confirmation.reply?.replace('{hours}', String(owner.responseTimeHours))
    : '';
  const paragraphs = [greeting, texts.thanks, reply, confirmation.more].filter(
    (text): text is string => Boolean(text)
  );
  const cv = lead.language === 'pt' ? owner.cvLinkPT : owner.cvLinkEN;
  const links: [string, string][] = [
    [
      `${env.SITE_URL}/watch/${lead.language}/projects`,
      confirmation.projects ?? '',
    ],
  ];
  if (cv && HTTP_URL.test(cv)) links.push([cv, confirmation.cv ?? '']);
  const notice = confirmation.notice ?? '';
  return {
    from: env.MAIL_FROM_NOREPLY,
    to: lead.email,
    subject: texts.subject ?? '',
    reply_to: replyTo,
    html: page(
      lead.language,
      `${paragraphs.map(paragraph).join('')}<p style="margin:24px 0">${links.map(([href, text], index) => button(href, text, index === 0)).join(' ')}</p><p style="margin:0;font:700 20px/1.4 Georgia,serif">${escapeHtml(owner.name)}</p><p style="margin:24px 0 0;font-size:13px;color:#5f4d75">${escapeHtml(notice)}</p>`
    ),
    text: [
      ...paragraphs,
      links.map(([href, text]) => `${text}: ${href}`).join('\n'),
      owner.name,
      notice,
    ].join('\n\n'),
    tags: [{ name: 'category', value: 'lead_confirmation' }],
  };
}
