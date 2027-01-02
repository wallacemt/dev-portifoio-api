/**
 * Allowlist of which fields are free-text translatable per entity (ADR-03,
 * Bucket B/C in The-Blueprint-001 section 1 and 6). This is the single
 * source of truth for three consumers:
 *   - the hash used for change detection (enqueueTranslation.ts)
 *   - the payload actually sent to the LLM (worker.ts)
 *   - the fields merged back on read (applyTranslations.ts)
 *
 * A field NOT listed here is never sent to the LLM and never affects the
 * hash — allowlist over denylist, fail on the safe side (AC-13). This is
 * what keeps `techs`, every URL/id/date, and — critically —
 * `owner.password`/`secretWord`/`email` out of the provider payload.
 */
export const TRANSLATABLE = {
  project: ["title", "description"],
  // `title` is the skill's official/proper name (e.g. "MySQL", "React") —
  // translating it produces nonsense, so it's deliberately excluded.
  // `subSkils` are free-text descriptions and are translated.
  // `stack`/`type` are enum values used for filtering; `image` is a URL.
  skill: ["subSkils"],
  formation: ["title", "institution", "description"],
  badge: ["title", "description", "issuer"],
  certification: ["title", "description", "issuer"],
  // `name` is a proper noun — not translated.
  owner: ["about", "occupation", "tagline", "manifesto", "heroHighlightCaption"],
  service: ["title", "description", "category", "complexity", "deliveryTime"],
  // `org` is a proper noun — never translated.
  experience: ["role", "description", "highlights"],
  // `byline` (autor, estúdio) is a proper noun — never translated.
  interest: ["title", "note"],
  // Descrição da foto para leitores de tela.
  portrait: ["alt"],
  // Words of a visitor, sent only after the owner approves them. Name and link are personal data and never leave.
  review: ["message", "role"],
} as const;

export type EntityName = keyof typeof TRANSLATABLE;

/** Everything the owner registers is written in pt; a review is in the visitor's language. */
export function sourceLanguageOf(entity: EntityName, source: Record<string, unknown>): string {
  return entity === "review" && typeof source.language === "string" ? source.language : "pt";
}

/** `supported` lists the languages other than pt, which is only a target for records written in another one. */
export function targetLanguages(supported: readonly string[], sourceLanguage: string): string[] {
  return [...new Set(["pt", ...supported])].filter((language) => language !== sourceLanguage);
}

/** Reviews waiting for approval or rejected never go to the provider. */
export function canTranslate(entity: EntityName, source: Record<string, unknown>): boolean {
  return entity !== "review" || source.status === "approved";
}

export function isEntityName(value: string): value is EntityName {
  return value in TRANSLATABLE;
}

/**
 * Per-record exceptions to the allowlist: a proper noun that lives in a field
 * which is otherwise translatable (Blueprint-003, ADR-11/ADR-14).
 */
export function isTranslatableField(entity: EntityName, field: string, source: Record<string, unknown>): boolean {
  if (entity === "experience" && field === "role") return source.type !== "project";
  if (entity === "interest" && field === "title") return source.translateTitle === true;
  return true;
}

/** Picks only the translatable fields of `source` that are present, in stable key order. */
export function pickTranslatableFields(entity: EntityName, source: Record<string, unknown>): Record<string, unknown> {
  const fields = TRANSLATABLE[entity] as readonly string[];
  const picked: Record<string, unknown> = {};
  for (const field of fields) {
    if (field in source && isTranslatableField(entity, field, source)) picked[field] = source[field];
  }
  return picked;
}

/** Sem texto não há o que mandar à IA: um objeto vazio volta como falha. */
export function hasTranslatableText(fields: Record<string, unknown>): boolean {
  return Object.values(fields).some((value) => [value].flat().some((item) => typeof item === "string" && item.trim() !== ""));
}
