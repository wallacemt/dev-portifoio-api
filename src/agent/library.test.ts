import { describe, expect, it } from "@jest/globals";
import { join } from "node:path";
import { creditFor, isAudio } from "./library";

describe("crédito do arquivo", () => {
  const path = (name: string) => join("musicas", "MUSICAS", name);

  it("prefere as tags e, sem artista nelas, lê 'Artista - Título'", () => {
    expect(creditFor(path("03 - Samurai.mp3"), { title: "Samurai", artist: "Djavan, Stevie Wonder" })).toEqual({ title: "Samurai", artist: "Djavan, Stevie Wonder" });
    expect(creditFor(path("Rachel Reis - Brasa.flac"), {})).toEqual({ title: "Brasa", artist: "Rachel Reis" });
    expect(creditFor(path("x.mp3"), { title: "1. Djonga - 5 da Manhã (Clipe Oficial)" })).toEqual({ title: "5 da Manhã", artist: "Djonga" });
    expect(creditFor(path("x.mp3"), { title: "ÀVUÀ - Abrigo (acústico) (Visualizer", artist: "ÀVUÀ" })).toEqual({ title: "Abrigo (acústico)", artist: "ÀVUÀ" });
    expect(creditFor(path("x.mp3"), { title: "Canção - Ao Vivo", artist: "Liniker" })).toEqual({ title: "Canção - Ao Vivo", artist: "Liniker" });
  });

  it("sem artista, fica de fora em vez de adivinhar pela pasta", () => {
    expect(creditFor(path("1 Djonga    tôbe.mp3"), { title: "1 Djonga    tôbe" })).toBeNull();
    expect([isAudio("a.FLAC"), isAudio("capa.jpg")]).toEqual([true, false]);
  });
});
