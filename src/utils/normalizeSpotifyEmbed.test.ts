import { describe, expect, it } from "@jest/globals";
import { isTranslatableField } from "../translation/translatableFields";
import { interestSchema } from "../validations/interestValidation";
import { normalizeSpotifyEmbed } from "./normalizeSpotifyEmbed";

const ID = "5Q4tKpca7tWcnUHBjAWVac";
const EMBED = `https://open.spotify.com/embed/playlist/${ID}`;

describe("normalizeSpotifyEmbed (AC-S1)", () => {
  it.each([`playlist/${ID}?si=abc`, `intl-pt/playlist/${ID}`, `embed/playlist/${ID}`])("normalizes %s", (path) => {
    expect(normalizeSpotifyEmbed(`https://open.spotify.com/${path}`)).toBe(EMBED);
  });

  it.each([
    `http://open.spotify.com/playlist/${ID}`,
    `https://evil.com/open.spotify.com/playlist/${ID}`,
    `https://open.spotify.com.evil.com/playlist/${ID}`,
    "javascript:alert(1)",
    "https://open.spotify.com/playlist/curto",
    `https://open.spotify.com/playlist/${ID}x`,
    `https://open.spotify.com/artist/${ID}`,
  ])("rejects %s", (url) => {
    expect(normalizeSpotifyEmbed(url)).toBeNull();
  });
});

describe("interestSchema (AC-40)", () => {
  const parse = (patch: object) => interestSchema.safeParse({ category: "music", title: "Bach", ...patch });

  it("stores the normalized embed and only for music", () => {
    expect(parse({ embedUrl: `https://open.spotify.com/playlist/${ID}` }).data?.embedUrl).toBe(EMBED);
    expect(parse({ category: "book", embedUrl: EMBED }).success).toBe(false);
  });

  it("limits the note and rejects non-http links", () => {
    expect(parse({ note: "x".repeat(140) }).success).toBe(true);
    expect(parse({ note: "x".repeat(141) }).success).toBe(false);
    expect(parse({ url: "javascript:alert(1)" }).success).toBe(false);
  });

  it("only translates the title when asked (AC-39)", () => {
    expect(isTranslatableField("interest", "title", { translateTitle: false })).toBe(false);
    expect(isTranslatableField("interest", "title", { translateTitle: true })).toBe(true);
    expect(isTranslatableField("interest", "note", { translateTitle: false })).toBe(true);
  });
});
