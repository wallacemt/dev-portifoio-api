import { describe, expect, it } from "@jest/globals";
import { isTranslatableField, pickTranslatableFields } from "../translation/translatableFields";
import { showsInTimeline } from "../utils/timelineRules";
import { certificationSchema } from "../validations/badgesValidation";
import { experienceSchema } from "../validations/experienceValidation";
import { compareTimeline, landingItems, type TimelineItem } from "./timelineService";

const item = (id: string, overrides: Partial<TimelineItem> = {}): TimelineItem => ({
  kind: "experience",
  source: "experience",
  id,
  title: id,
  start: "2024-01",
  end: null,
  ...overrides,
});
const ids = (items: TimelineItem[]) => items.map(({ id }) => id);

describe("timeline ordering (ADR-13, AC-31)", () => {
  it("puts projected first, then current by start, then finished by end", () => {
    const items = [
      item("old", { end: "2023-05" }),
      item("current-2024"),
      item("planned", { projected: true, status: "planned", targetDate: "2026-01", start: "2026-01" }),
      item("studying-late", { projected: true, status: "in_progress", targetDate: null, start: null }),
      item("recent", { end: "2025-02" }),
      item("current-2025", { start: "2025-09" }),
      item("studying", { projected: true, status: "in_progress", targetDate: "2027-06", start: "2027-06" }),
    ];
    expect(ids(items.sort(compareTimeline))).toEqual([
      "studying", "studying-late", "planned", "current-2025", "current-2024", "recent", "old",
    ]);
  });

  it("fills the landing with experiences and current projects, or only featured ones", () => {
    const projects = ["a", "b", "c", "d", "e", "f"].map((id) => item(id, { kind: "project" }));
    const all = [item("milestone", { kind: "milestone" }), ...projects, item("done", { kind: "project", end: "2020-01" }), item("job", { end: "2021-01" })];
    expect(ids(landingItems(all))).toHaveLength(5);
    expect(ids(landingItems(all))).toContain("job");
    expect(ids(landingItems(all))).not.toContain("done");
    expect(ids(landingItems([...all, item("star", { featured: true })]))).toEqual(["star"]);
  });

  it("applies the default visibility by source (AC-30)", () => {
    expect(showsInTimeline("certification", { showInTimeline: null })).toBe(true);
    expect(showsInTimeline("formation", { showInTimeline: null, type: "technologist" })).toBe(true);
    expect(showsInTimeline("formation", { showInTimeline: null, type: "course" })).toBe(false);
    expect(showsInTimeline("formation", { showInTimeline: true, type: "course" })).toBe(true);
  });
});

describe("experience rules (AC-28)", () => {
  it("translates the role except for projects", () => {
    const source = { role: "Dev", description: "d", highlights: [], org: "Acme" };
    expect(pickTranslatableFields("experience", { ...source, type: "job" })).toHaveProperty("role");
    expect(pickTranslatableFields("experience", { ...source, type: "project" })).toEqual({ description: "d", highlights: [] });
    expect(isTranslatableField("experience", "role", { type: "project" })).toBe(false);
  });

  it("validates month format, order and organization", () => {
    const base = { type: "job", role: "Dev", org: "Acme", start: "2024-05", description: "Descrição longa" };
    const valid = (patch: object) => experienceSchema.safeParse({ ...base, ...patch }).success;
    expect(valid({})).toBe(true);
    expect(valid({ end: "2024-04" })).toBe(false);
    expect(valid({ start: "2024-13" })).toBe(false);
    expect(valid({ org: "" })).toBe(false);
    expect(valid({ org: "", type: "project" })).toBe(true);
  });
});

describe("certification status table (AC-C3)", () => {
  const base = { title: "AWS", description: "Descrição longa", issuer: "Amazon", ownerId: "o" };
  const issued = { issueDate: "2026-01-01", credentialUrl: "https://x.com" };
  it.each([
    [{ status: "in_progress" }, true],
    [{ status: "in_progress", targetDate: "2027-06-01" }, true],
    [{ status: "planned" }, true],
    [{ ...issued }, true],
    [{ issueDate: "2026-01-01" }, false],
    [{ credentialUrl: "https://x.com" }, false],
    [{ status: "in_progress", issueDate: "2026-01-01" }, false],
    [{ status: "in_progress", expirationDate: "2026-01-01" }, false],
    [{ ...issued, targetDate: "2027-06-01" }, false],
    [{ ...issued, issueDate: "não é data" }, false],
  ])("%j → %s", (patch, expected) => {
    expect(certificationSchema.safeParse({ ...base, ...patch }).success).toBe(expected);
  });
});
