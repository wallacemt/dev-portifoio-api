import { createHash, randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { SUPPORTED_LANGUAGES } from '../i18n';
import { pickTranslatableFields } from '../translation/translatableFields';
import type { FieldCrypto } from '../utils/fieldCrypto';
import { INTEREST_CATEGORIES } from '../validations/interestValidation';
import { PRIVACY_NOTICE_VERSIONS } from '../validations/leadValidation';
import {
  REVIEW_COLORS,
  REVIEW_FIGURES,
  REVIEW_STATUS,
} from '../validations/reviewValidation';
import { opsStacks } from './fakeOps';
import { SERVICE_USD_PRICES } from './serviceUsdPrices';

type Scenario = 'cheio' | 'vazio' | 'em-dia';

export function parseScenario(args: string[]): Scenario {
  if (!args.length) return 'cheio';
  const [flag, value] = args;
  let scenario: string | undefined;
  if (args.length === 2 && flag === '--cenario') scenario = value;
  if (args.length === 1 && flag?.startsWith('--cenario='))
    scenario = flag.slice('--cenario='.length);
  if (scenario === 'cheio' || scenario === 'vazio' || scenario === 'em-dia')
    return scenario;
  throw new Error('Use --cenario cheio, vazio ou em-dia.');
}

const dayMs = 86_400_000;
// Fotos aceitam caminho do próprio site; os demais formulários não.
const portraitImage = '/landing/retrato-janela.jpg';
const exampleSite = 'https://projetos.exemplo.test';
// Os formulários exigem URL completa e o next.config do site não libera domínio
// local: só `data:` atende às duas regras sem serviço externo.
function svgDataUrl(width: number, height: number, shapes: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${shapes}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
const icons = ['#1d3557', '#5a2a4f', '#0f4c5c', '#7a3b2e'].map((color) =>
  svgDataUrl(
    128,
    128,
    `<rect width="128" height="128" rx="24" fill="${color}"/><circle cx="64" cy="64" r="32" fill="#f2cc8f"/>`
  )
);
const covers = [
  ['#1d3557', '#e9a15b', '#17603a', 300],
  ['#5a2a4f', '#f2cc8f', '#2b2d5c', 940],
  ['#0f4c5c', '#fb8b24', '#5f0f40', 640],
  ['#33415c', '#c9e4ca', '#364f3c', 1040],
  ['#7a3b2e', '#ffd9a0', '#1f3a4d', 220],
].map(([sky, sun, hill, x]) =>
  svgDataUrl(
    1280,
    720,
    `<rect width="1280" height="720" fill="${sky}"/><circle cx="${x}" cy="250" r="110" fill="${sun}"/><path d="M0 500Q320 360 640 500T1280 470V720H0Z" fill="${hill}"/>`
  )
);
const leadStatuses = ['new', 'seen', 'replied', 'archived'] as const;
const projectTechs = [
  ['TypeScript', 'React'],
  ['Bun', 'MongoDB'],
  ['Redis', 'Docker'],
];
const projectNames = [
  'Ateliê da Nuvem',
  'Radar do Vale',
  'Arquivo das Ilhas',
  'Mapa de trilhas',
  'Feira do Bosque',
  'Caderno de campo',
  'Relógio de marés',
  'Estufa de bolso',
  'Museu do Vento',
  'Agenda da Vila',
  'Prateleira de empréstimos',
  'Observatório de estrelas',
  'Guia de sementes',
  'Oficina de bicicletas',
  'Roteiro de feiras',
  'Painel de chuva',
  'Catálogo de cerâmica',
  'Diário de bordo',
  'Pomar comunitário',
  'Coleção de mapas',
  'Inventário de ferramentas',
  'Calendário de oficinas',
  'Circuito de leitura',
  'Atlas das hortas de varanda, das pequenas estufas e dos jardins suspensos da cidade imaginária',
  'Acervo de jogos de papel',
  'Balcão de trocas',
] as const;

/** Sem `expected` na stack, o projeto exige só o primeiro container. */
function expectedContainers(stack?: (typeof opsStacks)[number]) {
  if (!stack) return [];
  const services =
    'expected' in stack ? stack.expected : [stack.containers[0].service];
  return services.map((service) => `${stack.name}-${service}`);
}

export function buildLocalFixtures(
  scenario: Scenario,
  credentials: {
    email: string;
    passwordHash: string;
    secretWordHash: string;
  },
  now: Date,
  crypto: FieldCrypto
) {
  const prefix = randomBytes(8).toString('hex');
  const id = (index: number) => prefix + index.toString(16).padStart(8, '0');
  // Mesmo ID de seed.ts e do padrão do site (portifolio-ws/src/lib/axios.ts).
  const ownerId = '685b41be6ba068f5fbe56d71';
  const day = (offset: number) => new Date(now.getTime() + offset * dayMs);
  const month = (offset: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
  const full = scenario === 'cheio';
  const baseOwner = {
    id: ownerId,
    email: credentials.email,
    password: credentials.passwordHash,
    secretWord: credentials.secretWordHash,
    name: 'Pessoa de Exemplo',
    about: 'Portfólio fictício para explorar o painel.',
    occupation: 'Desenvolvimento de software',
  };
  if (scenario === 'vazio') {
    return {
      owner: { ...baseOwner, pricing: undefined },
      projects: [],
      skills: [],
      experiences: [],
      formations: [],
      certifications: [],
      interests: [],
      services: [],
      reviews: [],
      leads: [],
      translations: [],
      portraits: [],
    };
  }
  const owner = {
    ...baseOwner,
    avatar: icons[0],
    tagline: 'Ferramentas digitais para pequenas comunidades',
    manifesto:
      'Gosto de entender como as pessoas trabalham antes de desenhar uma solução.',
    availability: { status: 'available', openTo: ['freelance', 'job'] },
    heroHighlight: {
      before: 'Conheça ',
      after: ' e outros projetos.',
      projectId: id(1),
    },
    heroHighlightCaption: 'Ferramentas de uma comunidade imaginária',
    responseTimeHours: 48,
    pricing: {
      budgetRanges: {
        BRL: priceRanges([2000, 6000, 15_000]),
        USD: priceRanges([1000, 3000, 7000]),
      },
      lastMarketReview: day(full ? -210 : -4),
      reviewIntervalDays: 180,
      sources: [`${exampleSite}/pesquisa-de-precos`],
    },
  } satisfies Prisma.ownerCreateInput;
  const deployedStacks = full
    ? opsStacks.filter((stack) => !('unassigned' in stack))
    : [];
  const projects = projectNames
    .slice(0, full ? projectNames.length : 8)
    .map((title, index) => {
      const ops = deployedStacks[index];
      const techs = projectTechs[index % projectTechs.length] ?? [];
      const cover =
        full && index % 7 === 3 ? '' : (covers[index % covers.length] ?? '');
      return {
        id: id(index + 1),
        ownerId,
        title,
        techs,
        description: `Projeto fictício ${index + 1}, criado para demonstrar ${title.toLowerCase()} no painel.`,
        activate: !(full && index % 6 === 5),
        deployment:
          full && index % 5 === 4
            ? undefined
            : `${exampleSite}/projeto-${index + 1}`,
        previewImage: cover,
        screenshots: cover ? [cover] : [],
        createdAt: day(-index - 6),
        lastUpdate: day(-index),
        stackName: ops?.name,
        containerNames: expectedContainers(ops),
        // Endereço privado: a API recusa e a verificação aparece como falha.
        healthUrl:
          ops?.name === 'arquivo-local'
            ? 'http://127.0.0.1:9098/health'
            : undefined,
      } satisfies Prisma.projectCreateManyInput;
    });
  const skills = [
    {
      title: 'React',
      stack: 'frontend',
      type: 'lib',
      subSkils: ['Interfaces acessíveis'],
    },
    {
      title: 'TypeScript',
      stack: 'backend',
      type: 'programmingLanguage',
      subSkils: ['Validação de dados'],
    },
    {
      title: 'MongoDB',
      stack: 'backend',
      type: 'database',
      subSkils: ['Modelagem de documentos'],
    },
    {
      title: 'Docker',
      stack: 'devops',
      type: 'containerTool',
      subSkils: ['Ambientes locais'],
    },
  ].map((skill, index) => ({
    ...skill,
    ownerId,
    image: icons[index % icons.length] as string,
    createdAt: day(-100),
  }));
  const experiences = [
    {
      type: 'freelance',
      role: 'Pessoa desenvolvedora',
      org: 'Cooperativa Lua de Papel',
      modality: 'remote',
      start: month(-7),
      featured: true,
    },
    {
      type: 'volunteer',
      role: 'Apoio à oficina de mapas',
      org: 'Biblioteca da Vila Imaginária',
      modality: 'onsite',
      start: month(-18),
      end: month(-10),
    },
    {
      type: 'project',
      role: projectNames[0],
      projectId: id(1),
      start: month(-2),
    },
  ].map((entry) => ({
    ...entry,
    ownerId,
    description: 'Atividade fictícia de planejamento, criação e revisão.',
    highlights: ['Organização de materiais'],
    techs: ['TypeScript'],
    createdAt: day(-20),
  }));
  const formations = [
    {
      title: 'Tecnologia em sistemas',
      type: 'technologist',
      initialDate: month(-38),
      endDate: month(-8),
      concluded: true,
    },
    {
      title: 'Oficina de interfaces',
      type: 'course',
      initialDate: month(-1),
      endDate: month(2),
      concluded: false,
    },
  ].map((entry, index) => ({
    ...entry,
    institution: 'Instituto Caminhos de Papel',
    image: covers[index % covers.length] as string,
    workload: 120,
    description: 'Formação fictícia com atividades práticas.',
    ownerId,
    createdAt: day(-40),
  }));
  const certifications = [
    {
      title: 'Fundamentos de dados',
      status: 'obtained',
      issueDate: day(-150),
      expirationDate: day(215),
      credentialUrl: `${exampleSite}/credencial`,
      featured: true,
    },
    {
      title: 'Interfaces acessíveis',
      status: 'in_progress',
      targetDate: day(45),
    },
    ...(full
      ? [
          {
            title: 'Operação de sistemas',
            status: 'in_progress',
            targetDate: day(-20),
          },
          {
            title: 'Redes de laboratório',
            status: 'obtained',
            issueDate: day(-400),
            expirationDate: day(-35),
            credentialUrl: `${exampleSite}/credencial-antiga`,
          },
          {
            title: 'Fundamentos de testes',
            status: 'planned',
            targetDate: day(150),
          },
        ]
      : []),
  ].map((entry, index) => ({
    ...entry,
    description: 'Certificação fictícia para demonstrar a trajetória.',
    issuer: 'Escola Farol de Papel',
    badgeImageUrl: icons[index % icons.length],
    ownerId,
    createdAt: day(-30),
  }));
  const interestTitles = {
    music: 'Canções da Gaveta',
    book: 'O Bosque de Papel',
    game: 'Ilhas de Cartão',
    anime: 'A Nuvem Viajante',
    film: 'O Farol de Vidro',
    series: 'Correio das Estrelas',
    other: 'Encadernação',
  };
  const interests = INTEREST_CATEGORIES.map((category, index) => ({
    category,
    title: interestTitles[category],
    byline: 'Coletivo Páginas Inventadas',
    note: 'Interesse fictício para a lista de exemplo.',
    status: ['now', 'favorite', 'done'][index % 3],
    ownerId,
    order: index,
    active: !full || index !== 5,
    createdAt: day(-18),
  }));
  const services = [
    {
      sId: 'frontend-dev',
      title: 'Interfaces para a web',
      category: 'frontend',
      technologies: ['React', 'TypeScript'],
      priceMin: 800,
      priceMax: 2500,
    },
    {
      sId: 'backend-dev',
      title: 'APIs para catálogos',
      category: 'backend',
      technologies: ['Bun', 'MongoDB'],
      priceMin: 1200,
      priceMax: 3500,
    },
    {
      sId: 'fullstack-app',
      title: 'Aplicações de ponta a ponta',
      category: 'fullstack',
      technologies: ['React', 'Bun'],
      priceMin: 2500,
      priceMax: 8000,
    },
    {
      sId: 'mobile-app',
      title: 'Aplicativos para oficinas',
      category: 'mobile',
      technologies: ['React Native', 'Expo'],
      priceMin: 3000,
      priceMax: 10_000,
    },
    {
      sId: 'devops-setup',
      title: 'Ambientes de desenvolvimento',
      category: 'devops',
      technologies: ['Docker', 'Redis'],
      priceMin: 600,
      priceMax: 2000,
    },
    {
      sId: 'api-integration',
      title: 'Ligações entre sistemas',
      category: 'backend',
      technologies: ['REST', 'OAuth'],
      priceMin: 400,
      priceMax: 1500,
    },
  ].map((entry, index) => ({
    ...entry,
    // Um serviço fica sem preço em dólar, para a página mostrar o recuo.
    ...(entry.sId !== 'api-integration' && SERVICE_USD_PRICES[entry.sId]),
    id: id(101 + index),
    ownerId,
    complexity: 'intermediário',
    deliveryTime: '2 a 4 semanas',
    description: 'Serviço fictício para demonstrar o catálogo.',
    currency: 'R$',
    createdAt: day(-110),
  }));
  const reviews = (full ? REVIEW_STATUS : ['approved']).map(
    (status, index) => ({
      ownerId,
      status,
      name: `Pessoa Leitora ${index + 1}`,
      role: 'Pessoa organizadora',
      relationship: index % 2 ? 'client' : 'colleague',
      aspect: index % 2 ? 'person' : 'developer',
      message:
        'A organização da oficina ficou clara e cada pessoa conseguiu acompanhar seu próprio ritmo.',
      figure: REVIEW_FIGURES[index],
      color: REVIEW_COLORS[index],
      language: 'pt',
      consentAt: day(-9 - index),
      createdAt: day(-9 - index),
    })
  );
  const leads = buildLocalLeads(full, ownerId, id(101), day, crypto);
  const translations = projects.slice(0, full ? 3 : 1).map((project, index) => {
    const status = (full ? ['done', 'pending', 'failed'] : ['done'])[index];
    return {
      entity: 'project',
      entityId: project.id,
      language: 'en',
      status,
      fields:
        status === 'done'
          ? {
              title: 'Cloud Workshop',
              description: 'A fictional project for the local dashboard.',
            }
          : {},
      sourceHash: createHash('sha256')
        .update(JSON.stringify(pickTranslatableFields('project', project)))
        .digest('hex'),
      attempts: status === 'failed' ? 3 : 0,
      lastError:
        status === 'failed' ? 'Falha simulada no tradutor.' : undefined,
      createdAt: day(-3),
      updatedAt: day(-2),
    } satisfies Prisma.translationCreateManyInput;
  });
  const portraits = [
    {
      ownerId,
      url: portraitImage,
      alt: 'Janela aberta para a tarde',
      order: 0,
      createdAt: day(-10),
    },
  ];
  return {
    owner,
    projects,
    skills,
    experiences,
    formations,
    certifications,
    interests,
    services,
    reviews,
    leads,
    translations,
    portraits,
  };
}

function buildLocalLeads(
  full: boolean,
  ownerId: string,
  serviceId: string,
  day: (offset: number) => Date,
  crypto: FieldCrypto
) {
  const [privacyNoticeVersion] = PRIVACY_NOTICE_VERSIONS;
  if (!privacyNoticeVersion)
    throw new Error('Versão do aviso de privacidade ausente.');
  return Array.from({ length: full ? 60 : 8 }, (_, index) => {
    const number = index + 1;
    const language =
      SUPPORTED_LANGUAGES[index % SUPPORTED_LANGUAGES.length] ?? 'pt';
    const kind = Math.floor(index / 8) % 2 === 0 ? 'project' : 'recruiter';
    const createdAt = day(-index - 1);
    const updatedAt = day(-index);
    const email = `contato-${number}@exemplo.test`;
    const request = leadRequest(index, kind, full, language, serviceId, crypto);
    return {
      ownerId,
      kind,
      language,
      createdAt,
      updatedAt,
      name: crypto.encrypt('name', `Pessoa Contato ${number}`),
      email: crypto.encrypt('email', email),
      emailHash: crypto.hmac(email),
      phone:
        index % 3 === 0
          ? crypto.encrypt(
              'phone',
              `+120255501${String(number).padStart(2, '0')}`
            )
          : undefined,
      preferredChannel: index % 3 === 0 ? 'whatsapp' : 'email',
      ...request,
      sourcePath: index % 2 ? 'contact' : 'landing',
      privacyNoticeVersion,
      ...leadLifecycle(index, full, day, createdAt, updatedAt),
    } satisfies Prisma.leadCreateManyInput;
  });
}

function leadRequest(
  index: number,
  kind: string,
  full: boolean,
  language: string,
  serviceId: string,
  crypto: FieldCrypto
) {
  const text =
    index === 0 && full
      ? 'Queremos organizar um catálogo para a feira fictícia, com espaço para as descrições e para os horários das oficinas.\n'
          .repeat(30)
          .trim()
      : `Mensagem fictícia sobre a iniciativa de número ${index + 1}.`;
  if (kind === 'recruiter') {
    return {
      company: crypto.encrypt('company', 'Estúdio Vento de Papel'),
      message: crypto.encrypt('message', text),
      jobUrl: crypto.encrypt('jobUrl', `${exampleSite}/oportunidade`),
    };
  }
  const currency = language === 'pt' ? 'BRL' : 'USD';
  const amounts =
    currency === 'BRL' ? { min: 2000, max: 6000 } : { min: 1000, max: 3000 };
  return {
    description: crypto.encrypt('description', text),
    serviceId,
    serviceTitle: 'Interfaces para a web',
    serviceIdPrefilled: index % 2 === 0,
    stage: 'idea',
    deadline: '1to3m',
    budgetRange: 'r2',
    currency,
    budgetSnapshot: { currency, ...amounts },
  };
}

function leadLifecycle(
  index: number,
  full: boolean,
  day: (offset: number) => Date,
  createdAt: Date,
  updatedAt: Date
) {
  const status = full
    ? leadStatuses[(index + Math.floor(index / 8)) % 4]
    : 'replied';
  const notifyStatus = (full && ['failed', 'pending'][index % 9]) || 'sent';
  const retainedUntil = full && index % 11 === 0 ? day(540) : undefined;
  return {
    status,
    spamCheck: full && index % 7 === 0 ? 'unverified' : 'passed',
    seenAt: status !== 'new' ? updatedAt : undefined,
    repliedAt: status === 'replied' ? updatedAt : undefined,
    archivedAt: status === 'archived' ? updatedAt : undefined,
    archivedReason: status === 'archived' ? 'no_fit' : undefined,
    notifyStatus,
    notifyAttempts:
      notifyStatus === 'failed' ? 3 : Number(notifyStatus === 'sent'),
    notifyNextAt: day(1),
    notifyLastError:
      notifyStatus === 'failed'
        ? 'Falha simulada no envio do aviso.'
        : undefined,
    ownerEmailSentAt: notifyStatus === 'sent' ? createdAt : undefined,
    retainedUntil,
    purgeAfter: retainedUntil ?? day(365 - index),
  };
}

function priceRanges([first, second, third]: [number, number, number]) {
  return [
    { key: 'r1', max: first },
    { key: 'r2', min: first, max: second },
    { key: 'r3', min: second, max: third },
    { key: 'r4', min: third },
  ];
}
