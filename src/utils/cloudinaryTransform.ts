const TRANSFORM = "q_auto:low/c_scale,w_1200/f_webp/";

/**
 * Remove a transformação que a leitura acrescenta. Os formulários devolvem a
 * URL que leram: sem isto, cada edição salva empilharia mais uma.
 */
export const originalCloudinary = (img: string): string => img.split(TRANSFORM).join("");

/** Capturas sem a capa, que a listagem acrescenta no início. */
export const galleryOf = ({ previewImage, screenshots }: { previewImage: string; screenshots: string[] }): string[] => {
  const cover = originalCloudinary(previewImage);
  return screenshots.map(originalCloudinary).filter((img) => img !== cover);
};

export const optimizeCloudinary = (img: string | null): string | null => {
  if (!img) return img;
  const original = originalCloudinary(img);
  //biome-ignore lint: this regex is correct
  return original.replace(/^.*\/upload\//, (match) => `${match}${TRANSFORM}`);
};
