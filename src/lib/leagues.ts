// Ligas e equipas (época 2025/26) para o perfil. Os números são os IDs da API-Football,
// usados para os logos em /public/logos (descarregados uma vez, servidos pela própria app).
// Na fase 2 a lista passa a vir da API.
const DATA: Record<string, { id: number; teams: Record<string, number> }> = {
  'Liga Portugal': {
    id: 94,
    teams: {
      Alverca: 4724, Arouca: 240, Benfica: 211, Braga: 217, 'Casa Pia': 4716, Estoril: 230,
      'Estrela da Amadora': 15130, 'Famalicão': 242, 'Gil Vicente': 762, 'Marítimo': 214, Moreirense: 215, Nacional: 225, Porto: 212,
      'Rio Ave': 226, 'Santa Clara': 227, Sporting: 228, Tondela: 218, 'Vitória SC': 224,
    },
  },
  'Premier League': {
    id: 39,
    teams: {
      Arsenal: 42, 'Aston Villa': 66, Bournemouth: 35, Brentford: 55, Brighton: 51, Burnley: 44, Chelsea: 49,
      'Crystal Palace': 52, Everton: 45, Fulham: 36, 'Leeds United': 63, Liverpool: 40, 'Manchester City': 50,
      'Manchester United': 33, Newcastle: 34, 'Nottingham Forest': 65, Sunderland: 746, Tottenham: 47, 'West Ham': 48,
      Wolverhampton: 39,
    },
  },
  'La Liga': {
    id: 140,
    teams: {
      'Alavés': 542, 'Athletic Club': 531, 'Atlético de Madrid': 530, Barcelona: 529, Celta: 538, Elche: 797,
      Espanyol: 540, Getafe: 546, Girona: 547, Levante: 539, Mallorca: 798, Osasuna: 727, 'Rayo Vallecano': 728,
      'Real Betis': 543, 'Real Madrid': 541, 'Real Oviedo': 718, 'Real Sociedad': 548, Sevilla: 536, Valencia: 532,
      Villarreal: 533,
    },
  },
  'Serie A': {
    id: 135,
    teams: {
      Atalanta: 499, Bologna: 500, Cagliari: 490, Como: 895, Cremonese: 520, Fiorentina: 502, Genoa: 495,
      'Hellas Verona': 504, Inter: 505, Juventus: 496, Lazio: 487, Lecce: 867, Milan: 489, Napoli: 492, Parma: 523,
      Pisa: 801, Roma: 497, Sassuolo: 488, Torino: 503, Udinese: 494,
    },
  },
  Bundesliga: {
    id: 78,
    teams: {
      Augsburg: 170, 'Bayer Leverkusen': 168, 'Bayern München': 157, 'Borussia Dortmund': 165,
      'Borussia Mönchengladbach': 163, 'Eintracht Frankfurt': 169, Freiburg: 160, 'Hamburger SV': 175, Heidenheim: 180,
      Hoffenheim: 167, 'Köln': 192, 'Mainz 05': 164, 'RB Leipzig': 173, 'St. Pauli': 186, Stuttgart: 172,
      'Union Berlin': 182, 'Werder Bremen': 162, Wolfsburg: 161,
    },
  },
  'Ligue 1': {
    id: 61,
    teams: {
      Angers: 77, Auxerre: 108, Brest: 106, 'Le Havre': 111, Lens: 116, Lille: 79, Lorient: 97, Lyon: 80,
      Marseille: 81, Metz: 112, Monaco: 91, Nantes: 83, Nice: 84, 'Paris FC': 114, 'Paris Saint-Germain': 85,
      Rennes: 94, Strasbourg: 95, Toulouse: 96,
    },
  },
  'Brasileirão': {
    id: 71,
    teams: {
      'Atlético-MG': 1062, Bahia: 118, Botafogo: 120, 'Ceará': 129, Corinthians: 131, Cruzeiro: 135, Flamengo: 127,
      Fluminense: 124, Fortaleza: 154, 'Grêmio': 130, Internacional: 119, Juventude: 152, Mirassol: 7848,
      Palmeiras: 121, 'Red Bull Bragantino': 794, Santos: 128, 'São Paulo': 126, Sport: 123, 'Vasco da Gama': 133,
      'Vitória': 136,
    },
  },
};

const byName = (a: string, b: string) => a.localeCompare(b, 'pt');

export const LEAGUES: Record<string, string[]> = Object.fromEntries(
  Object.entries(DATA).map(([l, d]) => [l, Object.keys(d.teams).sort(byName)]),
);

export const leagueLogo = (league: string) => (DATA[league] ? `/logos/leagues/${DATA[league].id}.png` : null);

export function teamLogo(team: string, league?: string) {
  const id = league ? DATA[league]?.teams[team] : Object.values(DATA).find((d) => d.teams[team])?.teams[team];
  return id ? `/logos/teams/${id}.png` : null;
}

/** IDs de todos os logos (para o script de download). */
export const LOGO_IDS = {
  leagues: Object.values(DATA).map((d) => d.id),
  teams: Object.values(DATA).flatMap((d) => Object.values(d.teams)),
};

/** IDs da API-Football a partir dos nomes usados no perfil (para favoritos). */
export const leagueIdOf = (league: string) => DATA[league]?.id ?? null;
export const teamIdOf = (team: string, league: string) => DATA[league]?.teams[team] ?? null;

/** Todas as equipas conhecidas, com a liga (para sugestões). */
export const ALL_TEAMS = Object.entries(DATA)
  .flatMap(([league, d]) => Object.entries(d.teams).map(([name, id]) => ({ name, id, league, leagueId: d.id })))
  .sort((a, b) => byName(a.name, b.name));
