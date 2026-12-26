/** Enfeites que não fazem outra gravação: "feat.", "remaster", "clipe oficial". Versão ao vivo continua sendo outra. */
const NOISE = /[([][^)\]]*\b(?:feat|ft|part|remaster(?:ed|izado)?|official|oficial|lyrics?|video|audio)\b[^)\]]*[)\]]|\s-\s[^-]*\bremaster(?:ed|izado)?\b.*$|\s(?:feat|ft)\.\s.*$/gi;

const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Quem assina primeiro: "Rachel Reis, Céu" é da Rachel Reis. */
export const mainArtist = (artist: string) => artist.split(/,|&|;|\s(?:feat|ft)\.?\s/i)[0]?.trim() ?? "";
export const artistKey = (artist: string) => plain(mainArtist(artist));
/** A mesma música escrita de jeitos diferentes dá a mesma chave. */
export const songKey = ({ title, artist }: { title: string; artist: string }) => `${plain(title.replace(NOISE, ""))}|${artistKey(artist)}`;
