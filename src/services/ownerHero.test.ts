import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { OwnerRepository } from "../repository/ownerRepository";
import { TranslationRepository } from "../translation/translationRepository";
import { ownerSchema } from "../validations/ownerValidations";
import { OwnerService } from "./ownerService";

const base = {
  id: "685b41be6ba068f5fbe56d71",
  name: "Wallace",
  email: "owner@example.com",
  password: "argon-hash",
  avatar: null,
  about: "Sobre em português",
  occupation: "Dev",
  birthDate: new Date("2000-01-01"),
  cvLinkPT: null,
  cvLinkEN: null,
  secretWord: "argon-secret",
  aiModel: null,
  tagline: null,
  availability: null,
  heroHighlight: null,
  heroHighlightCaption: null,
  manifesto: null,
  responseTimeHours: null,
};

const restores: (() => void)[] = [];
afterEach(() => {
  for (const restore of restores.splice(0)) restore();
});

function stub<T extends object, K extends keyof T>(target: T, key: K, impl: unknown) {
  const original = target[key];
  target[key] = impl as T[K];
  restores.push(() => {
    target[key] = original;
  });
}

describe("OwnerService hero (Blueprint-003, F1-B)", () => {
  it("applies the defaults when the document predates the hero fields (AC-H1)", async () => {
    stub(OwnerRepository.prototype, "findById", async () => base);
    const owner = await new OwnerService().getOwner(base.id);
    expect(owner.responseTimeHours).toBe(24);
    expect(owner.availability).toEqual({ status: "available", openTo: ["freelance", "job"] });
    expect(owner.heroHighlight).toBeNull();
    expect(owner).not.toHaveProperty("password");
    expect(owner).not.toHaveProperty("birthDate");
  });

  it("serves the translated tagline and highlight caption, keeping the numbers (AC-H1)", async () => {
    stub(OwnerRepository.prototype, "findById", async () => ({
      ...base,
      tagline: "Do zero à produção",
      heroHighlight: { before: "4min", after: "6s", projectId: null },
      heroHighlightCaption: "por campo traduzido",
    }));
    stub(TranslationRepository.prototype, "findDoneForEntities", async () => [
      { entityId: base.id, fields: { tagline: "From zero to production", heroHighlightCaption: "per translated field" } },
    ]);
    const owner = await new OwnerService().getOwner(base.id, "en");
    expect(owner.tagline).toBe("From zero to production");
    expect(owner.heroHighlight).toEqual({ before: "4min", after: "6s", projectId: null, caption: "per translated field" });
    expect(owner).not.toHaveProperty("heroHighlightCaption");
  });

  it("persists only known fields and never echoes password or secret word", async () => {
    const update = jest.fn(async (data: object) => ({ ...base, ...data }));
    stub(OwnerRepository.prototype, "updateOwner", update);
    stub(TranslationRepository.prototype, "findExisting", async () => ({ sourceHash: "x" }));
    stub(TranslationRepository.prototype, "upsertPending", async () => undefined);
    const body = { tagline: "Nova", secretWord: "hijack", aiModel: "x" };
    const updated = await new OwnerService().updateOwner(body, base.id);
    expect(update.mock.calls[0]?.[0]).toEqual({ tagline: "Nova" });
    expect(updated).not.toHaveProperty("password");
    expect(updated).not.toHaveProperty("secretWord");
    expect(updated.birthDate).toEqual(base.birthDate);
  });

  it.each([
    [{ tagline: "x".repeat(161) }],
    [{ manifesto: "x".repeat(201) }],
    [{ responseTimeHours: 0 }],
    [{ responseTimeHours: 169 }],
    [{ availability: { status: "maybe" as never, openTo: [] } }],
  ])("rejects %j", async (body) => {
    await expect(new OwnerService().updateOwner(body, base.id)).rejects.toMatchObject({ status: 400 });
  });
});

it("aceita cadastro sem data de nascimento e valida a data quando informada", () => {
  const input = { name: base.name, email: base.email, password: "senha-de-teste", about: base.about, occupation: base.occupation };
  expect(ownerSchema.parse(input)).not.toHaveProperty("birthDate");
  expect(ownerSchema.parse({ ...input, birthDate: base.birthDate }).birthDate).toEqual(base.birthDate);
  expect(ownerSchema.safeParse({ ...input, birthDate: new Date("2099-01-01") }).success).toBe(false);
});
