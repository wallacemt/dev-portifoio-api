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

const page = (language: string, content: string) =>
  `<!doctype html><html lang="${language}"><body style="margin:0;padding:24px;background:#f6f2fb;color:#1e0640;font:16px/1.6 Arial,sans-serif"><div style="max-width:560px;margin:0 auto;padding:28px;background:#fff;border-radius:12px">${content}</div></body></html>`;
const paragraph = (text: string) =>
  `<p style="margin:0 0 16px">${escapeHtml(text)}</p>`;
const link = (href: string, text: string) =>
  `<a href="${escapeHtml(href)}" style="color:#8921a6">${escapeHtml(text)}</a>`;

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
        `<tr><td style="padding:6px 12px 6px 0;color:#6b5a80;vertical-align:top">${name}</td><td style="padding:6px 0;white-space:pre-wrap;word-break:break-word">${escapeHtml(value)}</td></tr>`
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
      `<h1 style="margin:0 0 16px;font-size:20px">${title}</h1><table style="border-collapse:collapse;font-size:15px">${cells}</table><p style="margin:20px 0 0">${link(inbox, 'Abrir no painel')}</p>`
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
      `${paragraphs.map(paragraph).join('')}<p style="margin:0 0 16px">${links.map(([href, text]) => link(href, text)).join(' &nbsp; ')}</p>${paragraph(owner.name)}<p style="margin:24px 0 0;font-size:13px;color:#6b5a80">${escapeHtml(notice)}</p>`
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
