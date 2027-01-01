import { type ZodError, type ZodIssue, z } from "zod";
import { SUPPORTED_LANGUAGES } from "../i18n";
import { Exception } from "../utils/exception";
import { booleanQuery, ownerListSchema } from "./ownerListValidation";

/** Versão atual primeiro; a anterior continua aceita por causa do cache de página. */
export const PRIVACY_NOTICE_VERSIONS = ["2026-12"];

const HTTP_URL = /^https?:\/\//i;

const language = z.string().refine((value) => SUPPORTED_LANGUAGES.includes(value));
const httpUrl = z
  .string()
  .trim()
  .url()
  .max(500)
  .refine((value) => HTTP_URL.test(value));

const common = {
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  company: z.string().trim().max(160).optional(),
  language,
  sourcePath: z.enum(["landing", "contact", "services", "experience", "other"]),
  referrer: z.string().max(500).optional(),
  utmSource: z.string().max(100).optional(),
  utmMedium: z.string().max(100).optional(),
  utmCampaign: z.string().max(100).optional(),
  privacyNoticeVersion: z.string().refine((value) => PRIVACY_NOTICE_VERSIONS.includes(value)),
  website: z.string().max(200).optional(),
  elapsedMs: z.number().int().nonnegative().max(86_400_000),
  turnstileToken: z.string().min(1).max(2048),
};

export const leadCreateSchema = z
  .discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("project"),
        ...common,
        service: z.string().trim().min(1).max(60), // sId | "other" | "unknown"
        serviceOther: z.string().trim().max(160).optional(),
        serviceIdPrefilled: z.boolean().default(false),
        description: z.string().trim().min(20).max(2000),
        phone: z
          .string()
          .trim()
          .max(40)
          .regex(/^[+\d\s().-]*$/)
          .optional(),
        preferredChannel: z.enum(["email", "whatsapp"]).optional(),
      })
      .strict(),
    z
      .object({
        kind: z.literal("recruiter"),
        ...common,
        jobUrl: httpUrl.optional(),
        message: z.string().trim().max(2000).optional(),
      })
      .strict(),
  ])
  .superRefine((data, ctx) => {
    if (data.kind !== "project") return;
    if (data.preferredChannel === "whatsapp" && !data.phone) {
      ctx.addIssue({ code: "invalid_type", expected: "string", received: "undefined", path: ["phone"] });
    }
    if (data.serviceOther && data.service !== "other") {
      ctx.addIssue({ code: "custom", path: ["serviceOther"] });
    }
  });

export const leadEnrichSchema = z
  .object({
    token: z.string().min(40).max(64),
    stage: z.enum(["idea", "partial", "live"]).optional(),
    deadline: z.enum(["urgent", "1m", "1to3m", "flexible"]).optional(),
    budgetRange: z.enum(["r1", "r2", "r3", "r4", "unknown"]).optional(),
    techs: z
      .array(z.enum(["react_next", "node", "java_spring", "go", "flutter", "wordpress", "no_preference", "other"]))
      .max(8)
      .optional(),
    techsOther: z.string().trim().max(160).optional(),
    integrations: z
      .array(z.enum(["payments", "email", "whatsapp", "ai", "erp_crm", "social_login", "other"]))
      .max(7)
      .optional(),
    integrationsOther: z.string().trim().max(300).optional(),
    hasInfra: z.enum(["yes", "no", "unknown"]).optional(),
    materials: z.array(z.enum(["design", "requirements", "references"])).max(3).optional(),
    materialsUrl: httpUrl.optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .strict();

export const leadIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

const leadStatusFields = z
  .object({
    status: z.enum(["new", "seen", "replied", "archived"]),
    archivedReason: z.enum(["spam", "no_fit", "other"]).optional(),
  })
  .strict();

const hasValidArchivedReason = (data: z.infer<typeof leadStatusFields>) => data.status === "archived" || !data.archivedReason;
const archivedReasonError = { message: "O motivo só se aplica a leads arquivados" };

export const leadStatusSchema = leadStatusFields.refine(hasValidArchivedReason, archivedReasonError);

export const leadBatchStatusSchema = leadStatusFields
  .extend({ ids: z.array(leadIdSchema).min(1).max(50) })
  .refine(hasValidArchivedReason, archivedReasonError);

export const leadListSchema = ownerListSchema.extend({
  status: z.enum(["new", "seen", "replied", "archived"]).optional(),
  kind: z.enum(["project", "recruiter"]).optional(),
  service: z
    .string()
    .regex(/^[a-f\d]{24}$/i)
    .optional(),
  leadLanguage: language.optional(),
  enriched: booleanQuery,
});

export type LeadCreateInput = z.infer<typeof leadCreateSchema>;
export type LeadEnrichInput = z.infer<typeof leadEnrichSchema>;
export type LeadBatchStatusInput = z.infer<typeof leadBatchStatusSchema>;
export type LeadStatusInput = z.infer<typeof leadStatusSchema>;
export type LeadListFilters = z.infer<typeof leadListSchema>;

function issueCode(issue: ZodIssue): string {
  if (issue.code === "invalid_type" && issue.received === "undefined") return "required";
  if (issue.code === "too_small") return "too_short";
  if (issue.code === "too_big") return "too_long";
  return "invalid";
}

/** Formato estável que o formulário mapeia para `contact.errors.<field>.<code>`. */
export function leadValidationError(error: ZodError): Exception {
  const fields = error.issues.flatMap((issue) =>
    issue.code === "unrecognized_keys"
      ? issue.keys.map((field) => ({ field, code: "unknown_field" }))
      : [{ field: String(issue.path[0] ?? ""), code: issueCode(issue) }]
  );
  return new Exception("validation_failed", 400, { fields });
}
