import type { Request } from "express";

/** O proxy (NPM) sobrescreve X-Real-IP; X-Forwarded-For é forjável (ADR-05). */
export function clientIp(req: Request): string {
  const header = req.headers["x-real-ip"];
  return (Array.isArray(header) ? header[0] : header) ?? req.socket.remoteAddress ?? "unknown";
}
