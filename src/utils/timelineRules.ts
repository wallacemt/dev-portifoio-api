const FORMATION_TYPES_SHOWN = ["technologist", "technical", "posGraduation"];

/** Valor explícito do dono ou, sem ele, o default por fonte (Blueprint-003, ADR-12). */
export function showsInTimeline(
  source: "formation" | "certification",
  record: { showInTimeline: boolean | null; type?: string }
): boolean {
  return record.showInTimeline ?? (source === "certification" || FORMATION_TYPES_SHOWN.includes(record.type ?? ""));
}

/** "YYYY-MM" ↔ dia 1 do mês, UTC. */
export const toMonth = (date: Date) => date.toISOString().slice(0, 7);
export const fromMonth = (month: string) => new Date(`${month}-01T00:00:00.000Z`);
