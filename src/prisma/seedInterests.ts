import { InterestService } from '../services/interestService';
import type {
  INTEREST_CATEGORIES,
  INTEREST_STATUS,
} from '../validations/interestValidation';
import { prisma } from './prismaClient';

type Seed = [
  category: (typeof INTEREST_CATEGORIES)[number],
  title: string,
  byline?: string,
  status?: (typeof INTEREST_STATUS)[number],
  extra?: { note?: string; embedUrl?: string },
];

const SEEDS: Seed[] = [
  [
    'music',
    'Concerto para Violino nº 4',
    'Mozart',
    'now',
    {
      note: 'O próximo da estante: já escolhi, agora falta estudar.',
    },
  ],
  [
    'music',
    'Playlist de música clássica para programar',
    'Wallace Santana',
    'favorite',
    {
      note: 'A trilha das minhas sessões de código.',
      embedUrl: 'https://open.spotify.com/playlist/5Q4tKpca7tWcnUHBjAWVac',
    },
  ],
  [
    'music',
    'Jazz',
    'Miles Davis, Art Blakey',
    'favorite',
    {
      note: 'Trilha da madrugada. Ainda vou aprender saxofone por causa dele.',
    },
  ],
  ['music', 'Bossa nova e MPB', 'Tom Jobim, Elis Regina, Djavan'],
  ['music', 'Rock', 'Queen'],
  ['music', 'Rap e trap'],
  [
    'book',
    'Doutor Sono',
    'Stephen King',
    'now',
    { note: 'Depois de O Iluminado e It, não dava para parar.' },
  ],
  [
    'book',
    'O Problema dos 3 Corpos',
    'Cixin Liu',
    'favorite',
    {
      note: 'A trilogia que eu recomendo para todo mundo.',
    },
  ],
  ['book', 'Devorador de Estrelas', 'Andy Weir'],
  ['book', '2041', 'Kai-Fu Lee e Chen Qiufan'],
  ['book', 'Duna', 'Frank Herbert'],
  ['book', 'Noites Brancas', 'Fiódor Dostoiévski'],
  ['book', 'O Iluminado', 'Stephen King'],
  ['book', 'It: A Coisa', 'Stephen King'],
  [
    'anime',
    'One Piece',
    'Eiichiro Oda',
    'favorite',
    {
      note: 'Favorito disparado: o mar e a liberdade da vida de pirata.',
    },
  ],
  [
    'anime',
    'Black Clover',
    'Yuki Tabata',
    'favorite',
    { note: 'Asta não tem magia nenhuma. Tem persistência.' },
  ],
  [
    'anime',
    'Blue Giant',
    'Shinichi Ishizuka',
    'favorite',
    { note: 'O filme que me fez querer um saxofone.' },
  ],
  [
    'anime',
    'Ao no Orchestra',
    'Makoto Akui',
    'favorite',
    { note: 'Uma orquestra de escola e um violino no centro.' },
  ],
  ['anime', 'Berserk', 'Kentaro Miura'],
  ['anime', 'Jujutsu Kaisen', 'Gege Akutami'],
  ['anime', 'Chainsaw Man', 'Tatsuki Fujimoto'],
  ['anime', 'Sakamoto Days', 'Yuto Suzuki'],
  ['anime', 'Solo Leveling', 'Chugong'],
  ['anime', 'Kimetsu no Yaiba', 'Koyoharu Gotouge'],
  [
    'game',
    'The Last of Us',
    'Naughty Dog',
    'favorite',
    { note: 'Os dois. Pela relação entre Joel e Ellie.' },
  ],
  [
    'game',
    'God of War',
    'Santa Monica Studio',
    'favorite',
    {
      note: 'God of War 2, no PS2, foi o meu primeiro videogame.',
    },
  ],
  [
    'game',
    'Spider-Man',
    'Insomniac Games',
    'favorite',
    { note: 'O sonho de criança de balançar na teia, realizado.' },
  ],
  ['game', 'The Legend of Zelda', 'Nintendo'],
  ['game', 'The Callisto Protocol', 'Striking Distance Studios'],
  ['film', 'Kill Bill', 'Quentin Tarantino'],
  ['film', 'Pulp Fiction', 'Quentin Tarantino'],
  ['film', 'Django Livre', 'Quentin Tarantino'],
  ['film', 'Scarface', 'Brian De Palma'],
  ['film', 'O Poderoso Chefão', 'Francis Ford Coppola'],
  ['series', 'La Casa de Papel', 'Álex Pina'],
  ['series', 'Lupin', 'George Kay'],
  ['series', 'Vikings', 'Michael Hirst'],
  ['series', 'Spartacus', 'Steven S. DeKnight'],
  ['series', 'Rick e Morty', 'Justin Roiland e Dan Harmon'],
  ['other', 'Natação'],
  ['other', 'Comida japonesa'],
  [
    'other',
    'Tóquio',
    undefined,
    'favorite',
    { note: 'A viagem que ainda vou fazer.' },
  ],
];

/** Conteúdo de docs/conteudo/interesses.md. Idempotente por owner + categoria + título. */
export async function seedInterests(): Promise<number> {
  const owner = await prisma.owner.findFirst({ select: { id: true } });
  if (!owner) throw new Error('Nenhum owner cadastrado');
  const service = new InterestService();
  let created = 0;
  for (const [category, title, byline, status = 'favorite', extra] of SEEDS) {
    // biome-ignore lint/nursery/noAwaitInLoop: script sequencial; a ordem de criação define `order`.
    const existing = await prisma.interest.findFirst({
      where: { ownerId: owner.id, category, title },
    });
    if (existing) continue;
    await service.create(owner.id, {
      category,
      title,
      byline,
      status,
      ...extra,
    });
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
