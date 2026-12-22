import { InterestService } from "../services/interestService";
import type { INTEREST_CATEGORIES, INTEREST_STATUS } from "../validations/interestValidation";
import { prisma } from "./prismaClient";

type Seed = [
  category: (typeof INTEREST_CATEGORIES)[number],
  title: string,
  byline?: string,
  status?: (typeof INTEREST_STATUS)[number],
  extra?: { note?: string; embedUrl?: string },
];

const SEEDS: Seed[] = [
  ["music", "Concerto para Violino, Op. 35", "Tchaikovsky", "now", { note: "Estudando o 2º movimento." }],
  ["music", "Playlist de música clássica para programar", "Wallace Santana", "favorite", {
    note: "A trilha das minhas sessões de código.",
    embedUrl: "https://open.spotify.com/playlist/5Q4tKpca7tWcnUHBjAWVac",
  }],
  ["music", "Bossa nova e MPB", "Tom Jobim, Elis Regina"],
  ["music", "Rap e trap"],
  ["book", "Doutor Sono", "Stephen King", "now", { note: "Depois de O Iluminado e It." }],
  ["game", "The Last of Us", "Naughty Dog"],
  ["game", "Spider-Man: Miles Morales", "Insomniac"],
  ["game", "God of War", "Santa Monica Studio"],
  ["anime", "One Piece", "Eiichiro Oda"],
  ["anime", "Berserk"],
  ["anime", "Jujutsu Kaisen"],
  ["anime", "Chainsaw Man"],
  ["anime", "Sakamoto Days"],
  ["film", "Kill Bill", "Quentin Tarantino"],
  ["film", "Pulp Fiction", "Quentin Tarantino"],
  ["film", "Django Livre", "Quentin Tarantino"],
  ["series", "La Casa de Papel"],
  ["series", "Lupin"],
  ["series", "Vikings"],
  ["series", "Spartacus"],
];

/** Conteúdo inicial (Blueprint-003, §7.6). Idempotente por owner + categoria + título. */
export async function seedInterests(): Promise<number> {
  const owner = await prisma.owner.findFirst({ select: { id: true } });
  if (!owner) throw new Error("Nenhum owner cadastrado");
  const service = new InterestService();
  let created = 0;
  for (const [category, title, byline, status = "favorite", extra] of SEEDS) {
    // biome-ignore lint/nursery/noAwaitInLoop: script sequencial; a ordem de criação define `order`.
    const existing = await prisma.interest.findFirst({ where: { ownerId: owner.id, category, title } });
    if (existing) continue;
    await service.create(owner.id, { category, title, byline, status, ...extra });
    created++;
  }
  return created;
}

if (require.main === module) {
  seedInterests()
    .then((created) => {
      // biome-ignore lint/suspicious/noConsole: saída do script.
      console.log(`${created} interesses criados`);
      process.exit(0);
    })
    .catch((error) => {
      // biome-ignore lint/suspicious/noConsole: saída do script.
      console.error(error);
      process.exit(1);
    });
}
