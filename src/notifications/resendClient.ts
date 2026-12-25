import { env } from '../env';

export interface Email {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  reply_to?: string;
  headers?: Record<string, string>;
  tags?: { name: string; value: string }[];
}

/** `retry`: vale tentar de novo (limite, instabilidade, tempo esgotado). A mensagem não leva dados do e-mail. */
export class EmailError extends Error {
  readonly retry: boolean;
  constructor(message: string, retry: boolean) {
    super(message);
    this.retry = retry;
  }
}

const ERROR_NAME = /^[a-z_]{1,60}$/;

export const isEmailConfigured = () => Boolean(env.RESEND_API_KEY);

/** A mesma chave, em até 24 h, não envia duas vezes: vale para tentativas que falharam sem resposta. */
export async function sendEmail(
  email: Email,
  idempotencyKey: string
): Promise<string | undefined> {
  let response: Response;
  try {
    response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(email),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new EmailError('Resend sem resposta', true);
  }
  const body = (await response.json().catch(() => ({}))) as {
    id?: string;
    name?: string;
  };
  if (response.ok) return body.id;
  // Já foi aceito antes com esta chave; só o conteúdo mudou desde então.
  if (body.name === 'invalid_idempotent_request') return;
  const { status } = response;
  const name = ERROR_NAME.test(body.name ?? '') ? ` (${body.name})` : '';
  // 401 e 403 são chave ou domínio por configurar: dá para resolver sem perder o aviso.
  throw new EmailError(
    `Resend respondeu ${status}${name}`,
    status >= 500 || [401, 403, 408, 409, 429].includes(status)
  );
}
