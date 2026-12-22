import { z } from "zod";

export const timelineQuerySchema = z.object({
  language: z.string().max(10).optional(),
  view: z.enum(["full", "landing"]).default("full"),
  kinds: z
    .string()
    .transform((value) => value.split(","))
    .pipe(z.array(z.enum(["experience", "project", "milestone"])))
    .optional(),
});

export type TimelineQuery = z.infer<typeof timelineQuerySchema>;
