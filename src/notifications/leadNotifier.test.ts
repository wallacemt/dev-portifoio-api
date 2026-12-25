import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { env } from '../env';
import { SUPPORTED_LANGUAGES } from '../i18n';
import { prisma } from '../prisma/prismaClient';
import {
  type DecryptedLead,
  LeadRepository,
} from '../repository/leadRepository';
import { confirmationEmail, ownerEmail } from './leadEmails';
import { notifyLead } from './leadNotifier';

const restores: (() => void)[] = [];
function stub<T extends object, K extends keyof T>(
  target: T,
  key: K,
  impl: unknown
) {
  const original = target[key];
  target[key] = impl as T[K];
  restores.push(() => {
    target[key] = original;
  });
}

const owner = {
  name: 'Wallace Santana',
  email: 'dono@example.com',
  responseTimeHours: 24,
  cvLinkPT: 'https://cv.example/pt',
  cvLinkEN: null,
};
const newLead = (overrides: object = {}) =>
  ({
    id: 'a'.repeat(24),
    ownerId: 'b'.repeat(24),
    kind: 'project',
    name: 'Ana Maria',
    email: 'ana@example.com',
    language: 'pt',
    description: 'Um app de receitas',
    techs: [],
    integrations: [],
    materials: [],
    spamCheck: 'passed',
    status: 'new',
    notifyStatus: 'pending',
    notifyAttempts: 0,
    enrichNotifyPending: false,
    createdAt: new Date(),
    budgetSnapshot: null,
    ...overrides,
  }) as unknown as DecryptedLead;

/** Guarda o que o código gravou no contato e responde como o Resend. */
function setup(
  lead: DecryptedLead,
  respond: (call: number) => { status: number; body?: object } = () => ({
    status: 200,
    body: { id: 'email' },
  })
) {
  const saved: Record<string, unknown> = {};
  let claims = 0;
  stub(
    prisma.lead,
    'updateMany',
    async ({ data }: { data: Record<string, unknown> }) => {
      if (data.notifyClaimedAt instanceof Date) claims++;
      Object.assign(saved, data);
      Object.assign(lead, data);
      return { count: 1 };
    }
  );
  stub(prisma.owner, 'findUnique', async () => owner);
  stub(LeadRepository.prototype, 'findForNotification', async () => lead);
  const sent: {
    key: string;
    to: string;
    from: string;
    subject: string;
    reply_to?: string;
  }[] = [];
  let calls = 0;
  jest.spyOn(global, 'fetch').mockImplementation((async (
    _url: string,
    init: { headers: Record<string, string>; body: string }
  ) => {
    const { status, body = {} } = respond(++calls);
    if (status === 200)
      sent.push({
        key: init.headers['Idempotency-Key'] as string,
        ...JSON.parse(init.body),
      });
    return { ok: status === 200, status, json: async () => body } as Response;
  }) as unknown as typeof fetch);
  return { saved, sent, claims: () => claims };
}

beforeEach(() => stub(env, 'RESEND_API_KEY', 're_test'));
afterEach(() => {
  for (const restore of restores.splice(0)) restore();
  jest.restoreAllMocks();
});

describe('notifyLead', () => {
  it('avisa o dono e depois agradece a quem escreveu', async () => {
    const { sent, saved } = setup(newLead());
    await notifyLead('id');
    expect(
      sent.map(({ key, to, reply_to }) => [key.split('/').pop(), to, reply_to])
    ).toEqual([
      ['owner', 'dono@example.com', 'ana@example.com'],
      ['confirm', 'ana@example.com', 'dono@example.com'],
    ]);
    expect(saved).toMatchObject({
      notifyStatus: 'sent',
      notifyClaimedAt: null,
    });
  });

  it('sem a chave do Resend, não envia nem mexe no contato', async () => {
    stub(env, 'RESEND_API_KEY', undefined);
    const { sent, claims } = setup(newLead());
    await notifyLead('id');
    expect([sent.length, claims()]).toEqual([0, 0]);
  });

  it('na nova tentativa, não repete o aviso que já saiu', async () => {
    const lead = newLead();
    const { sent, saved } = setup(lead, (call) =>
      call === 2 ? { status: 503 } : { status: 200 }
    );
    await notifyLead('id');
    expect(saved).toMatchObject({
      notifyStatus: 'pending',
      notifyAttempts: 1,
      notifyLastError: 'Resend respondeu 503',
    });
    await notifyLead('id');
    expect(sent.map(({ key }) => key.split('/').pop())).toEqual([
      'owner',
      'confirm',
    ]);
    expect(saved.notifyStatus).toBe('sent');
  });

  it('para na décima falha, e na primeira quando repetir não adianta', async () => {
    const last = setup(newLead({ notifyAttempts: 9 }), () => ({ status: 503 }));
    await notifyLead('id');
    expect(last.saved.notifyStatus).toBe('failed');
    jest.restoreAllMocks();
    const invalid = setup(newLead(), () => ({
      status: 422,
      body: { name: 'validation_error' },
    }));
    await notifyLead('id');
    expect(invalid.saved).toMatchObject({
      notifyStatus: 'failed',
      notifyLastError: 'Resend respondeu 422 (validation_error)',
    });
  });

  it('não agradece a contato sem verificação, antigo ou marcado como spam', async () => {
    for (const overrides of [
      { spamCheck: 'unverified' },
      { createdAt: new Date(Date.now() - 2 * 86_400_000) },
      { archivedReason: 'spam' },
    ]) {
      const { sent } = setup(newLead(overrides));
      await notifyLead('id');
      expect(sent.map(({ to }) => to)).toEqual(['dono@example.com']);
      jest.restoreAllMocks();
    }
  });

  it('detalhes que chegam depois geram um segundo aviso, só ao dono', async () => {
    const lead = newLead({
      notifyStatus: 'sent',
      ownerEmailSentAt: new Date(),
      confirmationSentAt: new Date(),
      enrichNotifyPending: true,
    });
    const { sent, saved } = setup(lead);
    await notifyLead('id');
    expect(sent.map(({ key }) => key.split('/').pop())).toEqual(['enriched']);
    expect(saved.enrichNotifyPending).toBe(false);
  });

  it('detalhes que já estavam no primeiro aviso não geram outro', async () => {
    const { sent, saved } = setup(
      newLead({
        enrichedAt: new Date(),
        enrichNotifyPending: true,
        stage: 'idea',
      })
    );
    await notifyLead('id');
    expect(sent.map(({ key }) => key.split('/').pop())).toEqual([
      'owner',
      'confirm',
    ]);
    expect(saved.enrichNotifyPending).toBe(false);
  });
});

describe('textos dos e-mails', () => {
  it('escapa o que veio do formulário e mantém o assunto em uma linha', () => {
    const { html, subject } = ownerEmail(
      newLead({
        name: '<script>x</script>\r\nBcc: y',
        description: '<img src=x>',
      }),
      'dono@example.com'
    );
    expect(html).not.toMatch(/<script|<img src=x/);
    expect(html).toContain('&lt;img src=x&gt;');
    expect(subject).not.toMatch(/[\r\n]/);
  });

  it.each([
    ['Ana Maria', 'Oi, Ana!'],
    ['<b>x</b> visit evil.com', 'Oi!'],
    ['evil.com', 'Oi!'],
    ['$& João', 'Oi!'],
    ['João Silva', 'Oi, João!'],
  ])('com o nome %j, a saudação é %j', (name, greeting) => {
    const { text } = confirmationEmail(
      newLead({ name, description: 'SEGREDO', company: 'EMPRESA' }),
      owner,
      owner.email
    );
    expect(text.split('\n')[0]).toBe(greeting);
    expect(text).not.toMatch(/SEGREDO|EMPRESA|evil/);
  });

  it('tem os dois agradecimentos completos em cada idioma', () => {
    for (const language of SUPPORTED_LANGUAGES) {
      for (const kind of ['project', 'recruiter']) {
        const { subject, text, html } = confirmationEmail(
          newLead({ language, kind }),
          owner,
          owner.email
        );
        expect(subject.length).toBeGreaterThan(4);
        expect(text).toContain('24');
        expect(text).toContain('Ana');
        expect(`${subject}${text}${html}`).not.toMatch(/undefined|\{\w+\}/);
      }
    }
  });
});
