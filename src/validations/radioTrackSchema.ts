import { z } from "zod";

const title = z.string().trim().min(1, "Informe o título").max(120);
const artist = z.string().trim().min(1, "Informe o artista").max(160);

export const radioTrackSchema = z.object({ title, artist });
