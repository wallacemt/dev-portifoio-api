export class Exception extends Error {
   status: number;

  /** Campos extras do corpo da resposta (ex.: `fields`, `code`, `retryAfter`). */
  details?: Record<string, unknown>;

  constructor(message: string, status = 500, details?: Record<string, unknown>) {
    super(message);
    this.name = this.constructor.name;
    this.status = status;
    this.details = details;

    Error.captureStackTrace(this, this.constructor);
  }
}
