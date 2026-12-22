const SPOTIFY =
  /^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?(playlist|album|track)\/([A-Za-z0-9]{22})(?:[/?].*)?$/;

/**
 * Reconstrói a URL de embed a partir do tipo e do id: o valor vira `src` de um
 * iframe, então a string do usuário nunca é gravada (Blueprint-003, ADR-22).
 */
export function normalizeSpotifyEmbed(url: string): string | null {
  const [, type, id] = SPOTIFY.exec(url.trim()) ?? [];
  return type && id ? `https://open.spotify.com/embed/${type}/${id}` : null;
}
