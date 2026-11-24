// Catálogo de competições para sugestões e bandeiras. Os IDs são os da API-Football (logos no CDN, fora da quota).
// Há nomes repetidos entre países (Serie A, Premier League, Super League…): o país desfaz a ambiguidade.

export interface Competition {
  id: number;
  name: string;
  country: string;
  /** Código ISO da bandeira (flagcdn); null nas competições internacionais. */
  flag: string | null;
  aliases?: string[];
}

const C = (id: number, name: string, country: string, flag: string | null, aliases?: string[]): Competition => ({ id, name, country, flag, aliases });

export const CATALOG: Competition[] = [
  C(94, 'Liga Portugal', 'Portugal', 'pt', ['Primeira Liga', 'Liga Betclic']),
  C(95, 'Liga Portugal 2', 'Portugal', 'pt', ['Segunda Liga']),
  C(96, 'Taça de Portugal', 'Portugal', 'pt'),
  C(97, 'Taça da Liga', 'Portugal', 'pt'),
  C(39, 'Premier League', 'Inglaterra', 'gb-eng', ['EPL']),
  C(40, 'Championship', 'Inglaterra', 'gb-eng'),
  C(41, 'League One', 'Inglaterra', 'gb-eng'),
  C(42, 'League Two', 'Inglaterra', 'gb-eng'),
  C(45, 'FA Cup', 'Inglaterra', 'gb-eng'),
  C(48, 'League Cup', 'Inglaterra', 'gb-eng', ['Carabao Cup', 'EFL Cup']),
  C(140, 'La Liga', 'Espanha', 'es', ['LaLiga', 'Primera División']),
  C(141, 'Segunda División', 'Espanha', 'es', ['LaLiga 2']),
  C(143, 'Copa del Rey', 'Espanha', 'es'),
  C(135, 'Serie A', 'Itália', 'it'),
  C(136, 'Serie B', 'Itália', 'it'),
  C(137, 'Coppa Italia', 'Itália', 'it'),
  C(78, 'Bundesliga', 'Alemanha', 'de'),
  C(79, '2. Bundesliga', 'Alemanha', 'de'),
  C(81, 'DFB Pokal', 'Alemanha', 'de', ['Taça da Alemanha']),
  C(61, 'Ligue 1', 'França', 'fr'),
  C(62, 'Ligue 2', 'França', 'fr'),
  C(66, 'Coupe de France', 'França', 'fr', ['Taça de França']),
  C(88, 'Eredivisie', 'Países Baixos', 'nl', ['Holanda']),
  C(89, 'Eerste Divisie', 'Países Baixos', 'nl'),
  C(144, 'Pro League', 'Bélgica', 'be', ['Jupiler Pro League']),
  C(179, 'Premiership', 'Escócia', 'gb-sct'),
  C(203, 'Süper Lig', 'Turquia', 'tr', ['Super Lig']),
  C(197, 'Super League', 'Grécia', 'gr'),
  C(207, 'Super League', 'Suíça', 'ch'),
  C(218, 'Bundesliga', 'Áustria', 'at'),
  C(119, 'Superliga', 'Dinamarca', 'dk'),
  C(113, 'Allsvenskan', 'Suécia', 'se'),
  C(103, 'Eliteserien', 'Noruega', 'no'),
  C(106, 'Ekstraklasa', 'Polónia', 'pl'),
  C(345, 'Czech Liga', 'Chéquia', 'cz'),
  C(333, 'Premier League', 'Ucrânia', 'ua'),
  C(235, 'Premier League', 'Rússia', 'ru'),
  C(307, 'Pro League', 'Arábia Saudita', 'sa', ['Saudi Pro League']),
  C(253, 'MLS', 'Estados Unidos', 'us', ['Major League Soccer']),
  C(262, 'Liga MX', 'México', 'mx'),
  C(71, 'Serie A', 'Brasil', 'br', ['Brasileirão']),
  C(72, 'Serie B', 'Brasil', 'br'),
  C(73, 'Copa do Brasil', 'Brasil', 'br'),
  C(128, 'Liga Profesional', 'Argentina', 'ar'),
  C(98, 'J1 League', 'Japão', 'jp'),
  C(2, 'Champions League', 'Europa', null, ['Liga dos Campeões', 'UCL']),
  C(3, 'Europa League', 'Europa', null, ['Liga Europa', 'UEL']),
  C(848, 'Conference League', 'Europa', null, ['Liga Conferência', 'UECL']),
  C(13, 'Copa Libertadores', 'América do Sul', null, ['Libertadores']),
  C(11, 'Copa Sudamericana', 'América do Sul', null, ['Sudamericana']),
  C(1, 'Mundial', 'Mundo', null, ['World Cup', 'Campeonato do Mundo']),
  C(15, 'Mundial de Clubes', 'Mundo', null, ['Club World Cup']),
  C(4, 'Euro', 'Europa', null, ['Campeonato da Europa']),
  C(5, 'Nations League', 'Europa', null, ['Liga das Nações']),
  C(43, 'National League', 'Inglaterra', 'gb-eng'),
  C(180, 'Championship', 'Escócia', 'gb-sct'),
  C(204, '1. Lig', 'Turquia', 'tr'),
  C(210, 'HNL', 'Croácia', 'hr'),
  C(283, 'Liga I', 'Roménia', 'ro'),
  C(286, 'Super Liga', 'Sérvia', 'rs'),
  C(271, 'NB I', 'Hungria', 'hu'),
  C(172, 'First League', 'Bulgária', 'bg'),
  C(332, 'Super Liga', 'Eslováquia', 'sk'),
  C(373, '1. SNL', 'Eslovénia', 'si'),
  C(318, '1. Division', 'Chipre', 'cy'),
  C(383, "Ligat Ha'Al", 'Israel', 'il'),
  C(357, 'Premier Division', 'Irlanda', 'ie'),
  C(244, 'Veikkausliiga', 'Finlândia', 'fi'),
  C(164, 'Úrvalsdeild', 'Islândia', 'is'),
  C(129, 'Primera Nacional', 'Argentina', 'ar'),
  C(265, 'Primera División', 'Chile', 'cl'),
  C(239, 'Primera A', 'Colômbia', 'co'),
  C(268, 'Primera División', 'Uruguai', 'uy'),
  C(281, 'Liga 1', 'Peru', 'pe'),
  C(242, 'Liga Pro', 'Equador', 'ec'),
  C(99, 'J2 League', 'Japão', 'jp'),
  C(292, 'K League 1', 'Coreia do Sul', 'kr'),
  C(169, 'Super League', 'China', 'cn'),
  C(188, 'A-League', 'Austrália', 'au'),
  C(301, 'Pro League', 'Emirados Árabes', 'ae'),
  C(305, 'Stars League', 'Catar', 'qa'),
  C(233, 'Premier League', 'Egito', 'eg'),
  C(200, 'Botola Pro', 'Marrocos', 'ma'),
  C(288, 'Premier Soccer League', 'África do Sul', 'za'),
  C(17, 'AFC Champions League', 'Ásia', null, ['Liga dos Campeões da Ásia', 'AFC Champions League Elite']),
  C(18, 'AFC Champions League Two', 'Ásia', null, ['Liga dos Campeões 2 da Ásia', 'AFC Cup', 'ACL2']),
  C(12, 'CAF Champions League', 'África', null),
  C(16, 'CONCACAF Champions Cup', 'América do Norte', null),
  C(531, 'Supertaça Europeia', 'Europa', null, ['UEFA Super Cup']),
  C(9, 'Copa América', 'América do Sul', null),
  C(10, 'Amigáveis', 'Mundo', null, ['Friendlies']),
];

// Competições que seguem o ano civil (a época na API é o próprio ano).
const CALENDAR = new Set([253, 71, 72, 73, 128, 98, 113, 103, 13, 11, 1, 15, 4, 5, 357, 244, 164, 129, 265, 239, 268, 281, 242, 99, 292, 169, 16, 531, 9, 10]);

/** Época na API-Football de uma competição do catálogo. VITE_APIFOOTBALL_SEASON força (plano free). */
export function catalogSeason(id: number, at = new Date()) {
  const forced = Number(import.meta.env.VITE_APIFOOTBALL_SEASON);
  if (forced) return forced;
  return CALENDAR.has(id) || at.getMonth() >= 6 ? at.getFullYear() : at.getFullYear() - 1;
}

const byId = new Map(CATALOG.map((c) => [c.id, c]));
const nameCount = new Map<string, number>();
CATALOG.forEach((c) => nameCount.set(c.name, (nameCount.get(c.name) ?? 0) + 1));

export const competitionById = (id: number) => byId.get(id);

/** Nome a guardar: só leva o país quando o nome existe em mais do que um. */
export const competitionLabel = (c: Pick<Competition, 'name' | 'country'>) => ((nameCount.get(c.name) ?? 0) > 1 ? `${c.name} (${c.country})` : c.name);

/** Competição de um texto guardado (rótulo exato, ou nome/alias sem ambiguidade). */
export function competitionByLabel(text: string | null | undefined): Competition | undefined {
  const t = norm(text ?? '');
  if (!t) return;
  const exact = CATALOG.find((c) => norm(competitionLabel(c)) === t);
  if (exact) return exact;
  const loose = CATALOG.filter((c) => norm(c.name) === t || c.aliases?.some((a) => norm(a) === t));
  return loose.length === 1 ? loose[0] : undefined;
}

// Países como vêm da API (inglês) → português e código da bandeira.
const API_COUNTRY: Record<string, [string, string | null]> = {
  Portugal: ['Portugal', 'pt'], England: ['Inglaterra', 'gb-eng'], Spain: ['Espanha', 'es'], Italy: ['Itália', 'it'],
  Germany: ['Alemanha', 'de'], France: ['França', 'fr'], Netherlands: ['Países Baixos', 'nl'], Belgium: ['Bélgica', 'be'],
  Scotland: ['Escócia', 'gb-sct'], Turkey: ['Turquia', 'tr'], Greece: ['Grécia', 'gr'], Switzerland: ['Suíça', 'ch'],
  Austria: ['Áustria', 'at'], Denmark: ['Dinamarca', 'dk'], Sweden: ['Suécia', 'se'], Norway: ['Noruega', 'no'],
  Poland: ['Polónia', 'pl'], 'Czech-Republic': ['Chéquia', 'cz'], Ukraine: ['Ucrânia', 'ua'], Russia: ['Rússia', 'ru'],
  'Saudi-Arabia': ['Arábia Saudita', 'sa'], USA: ['Estados Unidos', 'us'], Mexico: ['México', 'mx'], Brazil: ['Brasil', 'br'],
  Argentina: ['Argentina', 'ar'], Japan: ['Japão', 'jp'], World: ['Mundo', null], Croatia: ['Croácia', 'hr'],
  Romania: ['Roménia', 'ro'], Serbia: ['Sérvia', 'rs'], Hungary: ['Hungria', 'hu'], Bulgaria: ['Bulgária', 'bg'],
  Slovakia: ['Eslováquia', 'sk'], Slovenia: ['Eslovénia', 'si'], Cyprus: ['Chipre', 'cy'], Israel: ['Israel', 'il'],
  Ireland: ['Irlanda', 'ie'], Finland: ['Finlândia', 'fi'], Iceland: ['Islândia', 'is'], Chile: ['Chile', 'cl'],
  Colombia: ['Colômbia', 'co'], Uruguay: ['Uruguai', 'uy'], Peru: ['Peru', 'pe'], Ecuador: ['Equador', 'ec'],
  'South-Korea': ['Coreia do Sul', 'kr'], China: ['China', 'cn'], Australia: ['Austrália', 'au'], 'United-Arab-Emirates': ['Emirados Árabes', 'ae'],
  Qatar: ['Catar', 'qa'], Egypt: ['Egito', 'eg'], Morocco: ['Marrocos', 'ma'], 'South-Africa': ['África do Sul', 'za'],
};

/** Liga de um jogo da API → país em português, bandeira e o rótulo a guardar nas apostas. */
export function leagueMeta(l: { id: number; name: string; country: string; flag?: string | null }) {
  const known = byId.get(l.id);
  if (known) return { country: known.country, flag: flagUrl(known.flag), label: competitionLabel(known) };
  const [country, code] = API_COUNTRY[l.country] ?? [l.country, null];
  const clash = nameCount.has(l.name);
  return { country, flag: code ? flagUrl(code) : (l.flag ?? null), label: clash ? `${l.name} (${country})` : l.name };
}

export const flagUrl = (code: string | null | undefined) => (code ? `https://flagcdn.com/w40/${code}.png` : null);

/** Minúsculas e sem acentos, para pesquisar. */
export const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
