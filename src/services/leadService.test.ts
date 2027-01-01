import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { env } from "../env";
import { prisma } from "../prisma/prismaClient";
import { encryptLeadFields, LeadRepository } from "../repository/leadRepository";
import { pricingSchema } from "../validations/pricingValidation";
import { LeadService } from "./leadService";
import { BASELINE_PRICING } from "./pricingService";

const restores: (() => void)[] = [];
afterEach(() => {
  for (const restore of restores.splice(0)) restore();
  jest.restoreAllMocks();
});

function stub<T extends object, K extends keyof T>(target: T, key: K, impl: unknown) {
  const original = target[key];
  target[key] = impl as T[K];
  restores.push(() => {
    target[key] = original;
  });
}

function setup(siteverify: () => Promise<Response>) {
  const create = jest.fn(async (_data: { spamCheck?: string }) => "id");
  stub(LeadRepository.prototype, "create", create);
  stub(prisma.owner, "findFirst", async () => ({ id: "owner" }));
  const fetchSpy = jest.spyOn(global, "fetch").mockImplementation(siteverify as unknown as typeof fetch);
  return { create, fetchSpy };
}

let client = 0;
const send = (overrides: object = {}) =>
  new LeadService().create(
    {
      kind: "recruiter",
      name: "Ana Maria",
      email: `ana${++client}@example.com`,
      language: "pt",
      sourcePath: "contact",
      privacyNoticeVersion: "2026-12",
      elapsedMs: 9000,
      turnstileToken: "token",
      ...overrides,
    },
    `10.1.0.${client}`
  );
const siteverify = (body: object) => async () => ({ status: 200, json: async () => body }) as Response;
const passing = { success: true, action: "lead", hostname: "localhost" };

describe("LeadService.create (ADR-04)", () => {
  it("answers bots like a real submission, without captcha or write (AC-05)", async () => {
    const { create, fetchSpy } = setup(siteverify(passing));
    for (const bot of [{ website: "x" }, { elapsedMs: 100 }]) {
      expect((await send(bot)).enrichToken).toHaveLength(43);
    }
    expect(create).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("stores a verified lead as passed", async () => {
    const { create } = setup(siteverify(passing));
    await send();
    expect(create.mock.calls[0]?.[0].spamCheck).toBe("passed");
  });

  it.each([
    [{ success: false }],
    [{ ...passing, hostname: "evil.com" }],
    [{ ...passing, action: "login" }],
  ])("rejects a captcha result of %j (AC-T1)", async (result) => {
    const { create } = setup(siteverify(result));
    await expect(send()).rejects.toMatchObject({ status: 403, details: { code: "invalid" } });
    expect(create).not.toHaveBeenCalled();
  });

  it("does not spend the sender's daily allowance on refused checks", async () => {
    const email = "tentativas@example.com";
    setup(siteverify({ success: false }));
    for (let attempt = 0; attempt < 12; attempt++) await expect(send({ email })).rejects.toMatchObject({ status: 403 });
    setup(siteverify(passing));
    for (let accepted = 0; accepted < 10; accepted++) await send({ email });
    await expect(send({ email })).rejects.toMatchObject({ status: 429 });
  });

  it("only promises the confirmation e-mail when it will be sent", async () => {
    stub(env, "RESEND_API_KEY", "re_test");
    setup(siteverify(passing));
    expect((await send()).confirmation).toBe(true);
    expect((await send({ website: "x" })).confirmation).toBe(true);
    stub(env, "LEAD_CONFIRMATION_ENABLED", false);
    expect((await send()).confirmation).toBe(false);
    stub(env, "LEAD_CONFIRMATION_ENABLED", true);
    setup(async () => {
      throw new Error("timeout");
    });
    expect((await send()).confirmation).toBe(false);
  });

  it("keeps the lead as unverified when siteverify is down (AC-T1)", async () => {
    const { create } = setup(async () => {
      throw new Error("timeout");
    });
    await send();
    expect(create.mock.calls[0]?.[0].spamCheck).toBe("unverified");
  });
});

describe("LeadService.list", () => {
  it("monta assunto e trecho em uma linha a partir dos campos decifrados", async () => {
    const message = `  Olá\r\n\t mundo ${"😀".repeat(140)}  `;
    const encrypted = encryptLeadFields({ description: message });
    const rows = [
      { id: "1", kind: "project", serviceTitle: "Site", ...encrypted },
      { id: "2", kind: "project", ...encryptLeadFields({ serviceOther: "Loja", description: "Uma\n loja virtual" }) },
      { id: "3", kind: "recruiter", ...encryptLeadFields({ message: "Podemos\r\n conversar?" }) },
      { id: "4", kind: "recruiter", message: null },
      { id: "5", kind: "project", serviceTitle: null, serviceOther: null },
    ];
    expect(encrypted.description).not.toBe(message);
    stub(prisma.lead, "findMany", async () => rows);
    stub(prisma.lead, "count", async () => rows.length);

    const { leads } = await new LeadService().list("owner", {});
    expect(leads.map(({ subject, snippet }) => ({ subject, snippet }))).toEqual([
      { subject: "Site", snippet: `Olá mundo ${"😀".repeat(130)}` },
      { subject: "Loja", snippet: "Uma loja virtual" },
      { subject: "Recrutamento", snippet: "Podemos conversar?" },
      { subject: "Recrutamento", snippet: "" },
      { subject: "Projeto", snippet: "" },
    ]);
    expect(leads[0]).not.toHaveProperty("description");
    expect(leads[2]).not.toHaveProperty("message");
  });
});

describe("pricingSchema (AC-P2)", () => {
  const { BRL, USD } = BASELINE_PRICING.budgetRanges;
  const parse = (ranges: unknown) => pricingSchema.safeParse({ budgetRanges: { BRL: ranges, USD } }).success;

  it("accepts the baseline and rejects gaps, overlaps, wrong order and closed ends", () => {
    expect(parse(BRL)).toBe(true);
    const edit = (index: number, patch: object) => BRL.map((range, i) => (i === index ? { ...range, ...patch } : range));
    expect(parse(edit(1, { min: 2500 }))).toBe(false);
    expect(parse(edit(1, { max: 1000 }))).toBe(false);
    expect(parse(edit(3, { max: 90_000 }))).toBe(false);
    expect(parse(edit(0, { min: 100 }))).toBe(false);
    expect(parse([...BRL].reverse())).toBe(false);
    expect(parse(BRL.slice(0, 3))).toBe(false);
  });
});
