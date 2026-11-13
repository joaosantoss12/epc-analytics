// Memória local nome → logo das equipas que já passaram pela app (respostas da API-Football).
// Serve de recurso para apostas antigas que não guardaram o logo.
const KEY = 'stakely_team_logos';
const MAX = 4000;
let map: Record<string, string> | null = null;
let timer: number | undefined;

function load() {
  if (map) return map;
  try {
    map = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
  } catch {
    map = {};
  }
  return map!;
}

function save() {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    try {
      const m = load();
      const keys = Object.keys(m);
      if (keys.length > MAX) for (const k of keys.slice(0, keys.length - MAX)) delete m[k];
      localStorage.setItem(KEY, JSON.stringify(m));
    } catch {
      /* armazenamento cheio ou bloqueado: fica só em memória */
    }
  }, 800);
}

export function rememberLogo(name?: string | null, logo?: string | null) {
  if (!name || !logo) return;
  const m = load();
  if (m[name] === logo) return;
  delete m[name]; // reinserir no fim (as mais recentes ficam quando se corta)
  m[name] = logo;
  save();
}

export const knownLogo = (name: string): string | null => load()[name] ?? null;

type TeamLike = { name?: string; logo?: string } | undefined;

/** Regista as equipas de uma resposta de `fixtures` ou `teams`. */
export function rememberFrom(path: string, response: unknown[]) {
  if (path !== 'fixtures' && path !== 'teams') return;
  for (const r of response as { teams?: { home?: TeamLike; away?: TeamLike }; team?: TeamLike }[]) {
    if (r.team) rememberLogo(r.team.name, r.team.logo);
    if (r.teams) {
      rememberLogo(r.teams.home?.name, r.teams.home?.logo);
      rememberLogo(r.teams.away?.name, r.teams.away?.logo);
    }
  }
}
