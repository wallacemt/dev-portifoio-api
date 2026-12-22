import { z } from "zod";
import { clearable } from "./clearable";

export const badgeSchema = z.object({
  title: z.string().min(3, "Título deve ter no mínimo 3 caracteres"),
  description: z.string().min(10, "Descrição deve ter no mínimo 10 caracteres"),
  imageUrl: z.string().url("URL da imagem inválida"),
  issuer: z.string().min(2, "Emissor deve ter no mínimo 2 caracteres"),
  issueDate: z.date({
    required_error: "Data de emissão é obrigatória",
    invalid_type_error: "Data de emissão inválida",
  }),
  badgeUrl: clearable(z.string().url("URL do badge inválida")),
  ownerId: z.string().min(1, "ID do proprietário é obrigatório"),
});

export const badgeSchemaOptional = z.object({
  title: z.string().min(3, "Título deve ter no mínimo 3 caracteres").optional(),
  description: z.string().min(10, "Descrição deve ter no mínimo 10 caracteres").optional(),
  imageUrl: z.string().url("URL da imagem inválida").optional(),
  issuer: z.string().min(2, "Emissor deve ter no mínimo 2 caracteres").optional(),
  issueDate: z
    .date({
      invalid_type_error: "Data de emissão inválida",
    })
    .optional(),
  badgeUrl: clearable(z.string().url("URL do badge inválida")).optional(),
});

export const CERTIFICATION_STATUS = ["obtained", "in_progress", "planned"] as const;

/** Aceita Date ou ISO; "" e null contam como ausente. */
const optionalDate = (message: string) =>
  z.preprocess(
    (value) => (value === null || value === undefined || value === "" ? null : new Date(value as string)),
    z.date({ invalid_type_error: message }).nullable()
  );
const optionalUrl = (message: string) =>
  z.preprocess((value) => (value ? value : null), z.string().url(message).nullable());

export const certificationFields = z.object({
    title: z.string().min(3, "Título deve ter no mínimo 3 caracteres"),
    description: z.string().min(10, "Descrição deve ter no mínimo 10 caracteres"),
    issuer: z.string().min(2, "Emissor deve ter no mínimo 2 caracteres"),
    status: z.preprocess((value) => value ?? "obtained", z.enum(CERTIFICATION_STATUS)),
    issueDate: optionalDate("Data de emissão inválida"),
    targetDate: optionalDate("Previsão inválida"),
    expirationDate: optionalDate("Data de expiração inválida"),
    credentialId: z.preprocess((value) => (value ? value : null), z.string().nullable()),
    credentialUrl: optionalUrl("URL da credencial inválida"),
    badgeImageUrl: optionalUrl("URL da imagem do badge inválida"),
    certificateFile: optionalUrl("URL do certificado inválida"),
    featured: z.boolean().nullish(),
    showInTimeline: z.boolean().nullish(),
    ownerId: z.string().min(1, "ID do proprietário é obrigatório"),
});

/**
 * Datas e credencial dependem do status (Blueprint-003, ADR-21). O update
 * valida o registro mesclado, não só o patch.
 */
export const certificationSchema = certificationFields.superRefine((data, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (data.status === "obtained") {
      if (!data.issueDate) issue("issueDate", "Data de emissão é obrigatória para certificação obtida");
      if (!data.credentialUrl) issue("credentialUrl", "URL da credencial é obrigatória para certificação obtida");
      if (data.targetDate) issue("targetDate", "Previsão não se aplica a certificação obtida");
    } else {
      if (data.issueDate) issue("issueDate", "Data de emissão só se aplica a certificação obtida");
      if (data.expirationDate) issue("expirationDate", "Validade só se aplica a certificação obtida");
    }
  });

export type CertificationInput = z.infer<typeof certificationSchema>;
