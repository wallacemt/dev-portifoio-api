import { getUiTexts } from "../i18n";

/** Fotos que já vêm no site, na ordem de sempre: arquivo e chave da descrição em `landing`. */
const PHOTOS = [
  ["violino", "portraitViolin"],
  ["fones", "portraitHeadphones"],
  ["sombra", "portraitShadow"],
  ["laje", "portraitRooftop"],
  ["maos", "portraitHands"],
  ["quarto", "portraitRoom"],
  ["poltrona", "portraitArmchair"],
  ["janela", "portraitWindow"],
  ["cobre", "portraitCopper"],
] as const;

/** Ids fixos: gravar as fotos de fábrica duas vezes ao mesmo tempo dá erro de chave, não fotos repetidas. */
const idOf = (index: number) => `f0705${String(index + 1).padStart(19, "0")}`;

/** As fotos de fábrica com a descrição no idioma pedido. */
export function defaultPortraits(name: string, language?: string) {
  const texts = getUiTexts<Record<string, string>>("landing", language);
  return PHOTOS.map(([file, key], order) => ({
    id: idOf(order),
    url: `/landing/retrato-${file}.jpg`,
    crop: null,
    alt: (texts[key] ?? "").replace("{name}", () => name),
    order,
  }));
}
