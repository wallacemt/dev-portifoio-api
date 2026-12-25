import { describe, expect, it } from "@jest/globals";
import { canTranslate, pickTranslatableFields, sourceLanguageOf, targetLanguages } from "./translatableFields";

describe("review", () => {
  const review = { name: "Ana", link: "https://a.com", message: "Oi", role: null, language: "en", status: "approved" };

  it("sends only the words, never who wrote them", () => {
    expect(pickTranslatableFields("review", review)).toEqual({ message: "Oi", role: null });
  });
  it("goes from the visitor's language to every other one, pt included", () => {
    expect(targetLanguages(["en", "es"], sourceLanguageOf("review", review))).toEqual(["pt", "es"]);
    expect(targetLanguages(["en", "es"], sourceLanguageOf("project", {}))).toEqual(["en", "es"]);
  });
  it("waits for the owner's approval", () => {
    expect(canTranslate("review", { ...review, status: "pending" })).toBe(false);
    expect(canTranslate("project", {})).toBe(true);
  });
});

describe("pickTranslatableFields (skill)", () => {
  it("excludes title (proper noun) and includes subSkils", () => {
    const source = {
      title: "MySQL",
      subSkils: ["Consultas SQL", "Modelagem de dados"],
      stack: "backend",
      type: "database",
      image: "https://example.com/mysql.png",
    };

    expect(pickTranslatableFields("skill", source)).toEqual({
      subSkils: ["Consultas SQL", "Modelagem de dados"],
    });
  });
});
