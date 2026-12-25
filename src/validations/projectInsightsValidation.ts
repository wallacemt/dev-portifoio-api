import { z } from "zod";
import { Exception } from "../utils/exception";

export const projectUmamiSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("link"), websiteId: z.string().uuid("Website do Umami inválido") }).strict(),
  z.object({ action: z.literal("create") }).strict(),
  z.object({ action: z.literal("unlink") }).strict(),
]);

export const projectCaptureSchema = z
  .object({
    /** Caminhos dentro do site do projeto, ex.: "/" ou "/login". Sem efeito em `landing`, que abre o próprio link. */
    paths: z.array(z.string().trim().min(1).max(500)).min(1).max(4, "No máximo 4 telas por vez").default(["/"]),
    target: z.enum(["preview", "screenshots", "landing"]).default("preview"),
    /** Só para `screenshots`: acrescenta à galeria ou substitui tudo. */
    mode: z.enum(["append", "replace"]).default("append"),
    viewport: z.enum(["desktop", "mobile"]).default("desktop"),
    fullPage: z.boolean().default(false),
  })
  .strict()
  .refine((data) => data.target !== "preview" || data.paths.length === 1, {
    path: ["paths"],
    message: "A imagem de capa usa uma única tela",
  });

export type ProjectUmamiInput = z.infer<typeof projectUmamiSchema>;
export type ProjectCaptureInput = z.infer<typeof projectCaptureSchema>;

export function parseBody<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new Exception(parsed.error.issues[0]?.message ?? "Dados inválidos", 400);
  return parsed.data;
}
