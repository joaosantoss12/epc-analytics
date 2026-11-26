import { useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useData } from "../context/DataContext";
import { teamLogo } from "../lib/leagues";
import { canPurchase } from "../lib/native";
import { isPro, type PaidPlan } from "../lib/types";
import { BotToasts } from "./BotToasts";
import { Icon, type IconName } from "./Icon";
import { InstallButton } from "./InstallApp";
import { Logo } from "./Logo";
import { Crest } from "./LogoSelect";
import { Ticker } from "./Ticker";
import { Seasonal } from "./Seasonal";
import { ThemeMenu } from "./ThemeMenu";
import { OtherLinks } from "./OtherLinks";
import { PaneBridge, SplitView, useDesktop, useSplit } from "./SplitPane";
import { EMBED } from "../lib/embed";
import { PlanBadge, planLabel } from "./ui";

export interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  /** Plano mínimo (igual ao `min` do ProGate da página). */
  plan?: PaidPlan;
  hint?: string;
  /** Só para administradores. */
  admin?: boolean;
  /** No telemóvel fica no "Mais" em vez da barra de baixo. */
  more?: boolean;
}

export const MAIN_NAV: NavItem[] = [
  { to: "/", label: "Início", icon: "home" },
  { to: "/banca", label: "Banca", icon: "wallet" },
  { to: "/evolucao", label: "Evolução Banca", icon: "trendUp", more: true },
  { to: "/jogos", label: "Jogos", icon: "ball" },
  { to: "/multiplas", label: "Múltiplas", icon: "layers" },
];

export const TOOLS_NAV: NavItem[] = [
  {
    to: "/previsoes",
    label: "Previsões",
    icon: "sparkles",
    plan: "elite",
    hint: "O mais provável em cada mercado",
  },
  {
    to: "/value-bets",
    label: "Value Bets",
    icon: "gem",
    plan: "elite",
    hint: "Odds acima da probabilidade",
  },
  {
    to: "/live",
    label: "Planeamento",
    icon: "activity",
    plan: "elite",
    hint: "Jogos que batem nos teus filtros",
  },
  {
    to: "/planeamento-live",
    label: "Planeamento Live",
    icon: "zap",
    plan: "elite",
    hint: "Melhores jogos para entrar ao vivo",
  },
  {
    to: "/construtor",
    label: "Construtor de Múltiplas",
    icon: "zap",
    plan: "pro",
    hint: "Múltiplas com critérios reais",
  },
  {
    to: "/bots",
    label: "Bots",
    icon: "bell",
    plan: "master",
    hint: "Bots ao vivo com as tuas regras",
  },
  {
    to: "/diagnostico",
    label: "Diagnóstico",
    icon: "stethoscope",
    plan: "pro",
    hint: "O que a tua banca diz",
  },
  {
    to: "/comunidade",
    label: "Comunidade",
    icon: "users",
    hint: "Bancas públicas",
  },
  {
    to: "/craques",
    label: "Craques",
    icon: "cards",
    hint: "Jogo de cartas: packs, onze e jogos online",
  },
  {
    to: "/carreira",
    label: "Carreira",
    icon: "compass",
    hint: "Modo treinador: plantel, mercado e temporadas",
  },
  {
    to: "/apoio",
    label: "Apoio",
    icon: "send",
    hint: "Fala connosco: dúvidas e problemas",
  },
  {
    to: "/admin",
    label: "Admin",
    icon: "shield",
    admin: true,
    hint: "Utilizadores, preços, tips do modelo e tráfego",
  },
];

/** Página de topo (fora das ferramentas): só onde se pode comprar. */
export const PREMIUM_NAV: NavItem = { to: "/premium", label: "Apostas Premium EPC", icon: "ticket", hint: "As apostas premium do dia" };

/** Texto de um item do menu; no menu encolhido fica só para leitores de ecrã. */
function Label({ narrow, children }: { narrow: boolean; children: ReactNode }) {
  return narrow ? <span className="sr-only">{children}</span> : <Ticker>{children}</Ticker>;
}

/** Menu lateral encolhido (só ícones), lembrado neste browser. */
function useNarrowSidebar() {
  const [narrow, setNarrowState] = useState(() => {
    try {
      return localStorage.getItem("stakely_sidebar") === "narrow";
    } catch {
      return false;
    }
  });
  const setNarrow = (v: boolean) => {
    setNarrowState(v);
    try {
      localStorage.setItem("stakely_sidebar", v ? "narrow" : "wide");
    } catch {
      /* armazenamento indisponível */
    }
  };
  return [narrow, setNarrow] as const;
}

const SIDEBAR_WIDE = 240;
const SIDEBAR_NARROW = 72;

const linkCls = ({ isActive }: { isActive: boolean }) =>
  `relative flex min-h-[40px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
    isActive
      ? "bg-amber-soft text-amber before:absolute before:-left-3 before:top-2 before:h-6 before:w-[3px] before:rounded-r-full before:bg-amber"
      : "text-sub hover:bg-white/[0.04] hover:text-fg"
  }`;

/** Páginas que se podem abrir do lado direito do ecrã dividido. */
const SPLIT_PAGES: NavItem[] = [
  ...MAIN_NAV,
  ...TOOLS_NAV.filter((n) => !n.admin),
  { to: "/definicoes", label: "Definições", icon: "settings" },
];

export default function Layout() {
  return EMBED ? <PaneLayout /> : <FullLayout />;
}

/** Segunda página do ecrã dividido: só o conteúdo, sem barra lateral nem navegação. */
function PaneLayout() {
  return (
    <main className="min-w-0 px-4 pb-10 pt-5 sm:px-5">
      <Outlet />
      <PaneBridge />
    </main>
  );
}

function FullLayout() {
  const { signOut, session } = useAuth();
  const { profile } = useData();
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const [split, setSplit] = useSplit();
  const [narrow, setNarrow] = useNarrowSidebar();
  // Só anima a largura ao encolher/expandir o menu (não enquanto se arrasta o divisor do ecrã dividido).
  const [animating, setAnimating] = useState(false);
  function toggleNarrow() {
    setAnimating(true);
    setNarrow(!narrow);
    window.setTimeout(() => setAnimating(false), 250);
  }
  const sideW = narrow ? SIDEBAR_NARROW : SIDEBAR_WIDE;
  const side = (a: { isActive: boolean }) =>
    linkCls(a) + (narrow ? " justify-center !px-0" : "");
  const desktop = useDesktop();
  const splitOn = split.open && desktop;
  const name = profile?.nickname || session?.user.email?.split("@")[0] || "";
  const admin = !!profile?.is_admin;
  const tools = TOOLS_NAV.filter((n) => admin || !n.admin);

  function toggleSplit() {
    if (split.open) return setSplit({ open: false });
    // Do lado direito, a última página usada; se for a que já está aberta, outra.
    const here = "/" + (pathname.split("/")[1] ?? "");
    const last = "/" + (split.path.split(/[?#/]/)[1] ?? "");
    const path = last !== here ? split.path : here === "/banca" ? "/jogos" : "/banca";
    setSplit({ open: true, path });
  }

  return (
    <div
      className={`min-h-screen lg:grid ${animating ? "transition-[grid-template-columns] duration-200 ease-out motion-reduce:transition-none" : ""}`}
      style={
        desktop
          ? {
              gridTemplateColumns: splitOn
                ? `${sideW}px minmax(0, ${1 - split.frac}fr) minmax(0, ${split.frac}fr)`
                : `${sideW}px minmax(0, 1fr)`,
            }
          : undefined
      }
    >
      <Seasonal left={desktop ? sideW : 0} />

      {/* Barra lateral (desktop) */}
      <aside className="season-cap sticky top-0 hidden h-screen flex-col overflow-hidden whitespace-nowrap border-r border-line bg-panel px-3 py-5 lg:flex">
        <div className={`flex items-center ${narrow ? "flex-col gap-3" : "justify-between pl-2"}`}>
          <Logo compact={narrow} beta />
          <button
            type="button"
            onClick={toggleNarrow}
            aria-expanded={!narrow}
            aria-label={narrow ? "Expandir menu" : "Encolher menu"}
            title={narrow ? "Expandir menu" : "Encolher menu"}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-dim transition-colors hover:bg-white/[0.06] hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <Icon name={narrow ? "chevronRight" : "chevronLeft"} className="h-4 w-4" />
          </button>
        </div>
        <nav className={`space-y-1 ${narrow ? "mt-4" : "mt-8"}`}>
          {canPurchase && (
            <NavLink
              to={PREMIUM_NAV.to}
              className={(a) =>
                side(a) + (a.isActive ? "" : " !text-amber ring-1 ring-inset ring-amber/25")
              }
              title={narrow ? PREMIUM_NAV.label : PREMIUM_NAV.hint}
            >
              <Icon name={PREMIUM_NAV.icon} /> <Label narrow={narrow}>{PREMIUM_NAV.label}</Label>
            </NavLink>
          )}
          {MAIN_NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.to === "/"}
              className={side}
              title={narrow ? n.label : undefined}
            >
              <Icon name={n.icon} /> <Label narrow={narrow}>{n.label}</Label>
            </NavLink>
          ))}
        </nav>
        <div className="-mx-3 min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4">
          {narrow ? (
            <hr aria-hidden className="mx-2 my-4 border-line" />
          ) : (
            <p className="mb-2 mt-6 px-3 text-[11px] font-semibold uppercase tracking-wider text-dim">
              Ferramentas
            </p>
          )}
          <nav className="space-y-1">
            {tools.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className={side}
                title={narrow ? `${n.label}${n.plan ? ` (${planLabel(n.plan)})` : ""}` : undefined}
              >
                <span className="relative">
                  <Icon name={n.icon} />
                  {n.plan && narrow && (
                    <span className="absolute -right-1 -top-1 h-1.5 w-1.5 rounded-full bg-amber" aria-hidden />
                  )}
                </span>
                <Label narrow={narrow}>{n.label}</Label>
                {n.plan && !narrow && <PlanBadge plan={n.plan} className="ml-auto rounded px-1 py-px text-[9px]" />}
              </NavLink>
            ))}
          </nav>
          {canPurchase && <OtherLinks compact={narrow} />}
        </div>
        <div className="space-y-1 border-t border-line pt-3">
          {canPurchase && !isPro(profile) && (
            <NavLink
              to="/pro"
              title={narrow ? "Passar a PRO" : undefined}
              className={`mb-2 flex items-center gap-2 rounded-xl bg-amber-soft py-2.5 text-sm font-semibold text-amber hover:bg-amber/20 ${
                narrow ? "justify-center px-0" : "px-3"
              }`}
            >
              <Icon name="crown" /> <Label narrow={narrow}>Passar a PRO</Label>
            </NavLink>
          )}
          <button
            type="button"
            onClick={toggleSplit}
            aria-pressed={split.open}
            title={narrow ? "Ecrã dividido" : "Abrir uma segunda página ao lado desta"}
            className={side({ isActive: split.open }) + " w-full text-left"}
          >
            <Icon name="columns" /> <Label narrow={narrow}>Ecrã dividido</Label>
          </button>
          <InstallButton variant="side" narrow={narrow} className={side({ isActive: false }) + " w-full text-left"} />
          <NavLink to="/definicoes" className={side} title={narrow ? "Definições" : undefined}>
            <Icon name="settings" /> <Label narrow={narrow}>Definições</Label>
          </NavLink>
          <div className={`flex items-center gap-2 pt-2 ${narrow ? "flex-col" : "px-3"}`}>
            <span
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-amber-soft text-xs font-bold uppercase text-amber"
              title={narrow ? name : undefined}
            >
              {name.slice(0, 2)}
            </span>
            {!narrow && <Ticker className="flex-1 text-sm">{name}</Ticker>}
            {!narrow &&
              profile?.favorite_team &&
              teamLogo(
                profile.favorite_team,
                profile.favorite_league ?? undefined,
              ) && (
                <span title={profile.favorite_team}>
                  <Crest
                    src={teamLogo(
                      profile.favorite_team,
                      profile.favorite_league ?? undefined,
                    )}
                    size="sm"
                  />
                </span>
              )}
            <button
              onClick={signOut}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-dim hover:bg-loss-soft hover:text-loss"
              title="Terminar sessão"
              aria-label="Terminar sessão"
            >
              <Icon name="logout" className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Topo (mobile) */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-ink/90 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] backdrop-blur lg:hidden">
        <Logo beta />
        <div className="flex items-center gap-1">
          <InstallButton variant="header" />
          <ThemeMenu />
          <NavLink
            to="/definicoes"
            className="grid h-11 w-11 place-items-center rounded-xl text-sub hover:bg-white/5 hover:text-fg"
            aria-label="Definições"
          >
            <Icon name="settings" className="h-5 w-5" />
          </NavLink>
        </div>
      </header>

      {splitOn ? (
        <>
          <SplitView pages={SPLIT_PAGES} state={split} set={setSplit} sidebar={sideW} />
          <BotToasts />
        </>
      ) : (
        <main className="min-w-0 px-4 pb-28 pt-5 sm:px-5 lg:px-4 lg:pb-12 lg:pt-8">
          <Outlet />
          <BotToasts />
        </main>
      )}

      {/* Navegação inferior (mobile) */}
      <nav className="season-cap fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-panel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        {MAIN_NAV.filter((n) => !n.more).map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.to === "/"}
            onClick={() => setMoreOpen(false)}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 py-2.5 text-[11px] ${isActive ? "text-amber" : "text-sub"}`
            }
          >
            <Icon name={n.icon} className="h-5 w-5" />
            {n.label}
          </NavLink>
        ))}
        <button
          onClick={() => setMoreOpen((v) => !v)}
          className={`flex flex-col items-center gap-0.5 py-2.5 text-[11px] ${moreOpen ? "text-amber" : "text-sub"}`}
        >
          <Icon name="menu" className="h-5 w-5" />
          Mais
        </button>
      </nav>

      {moreOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/60 lg:hidden"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="absolute inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom))] max-h-[75vh] overflow-y-auto rounded-t-2xl border-t border-line bg-panel p-3"
            onClick={(e) => e.stopPropagation()}
          >
            {[...(canPurchase ? [PREMIUM_NAV] : []), ...MAIN_NAV.filter((n) => n.more), ...tools].map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                onClick={() => setMoreOpen(false)}
                className={linkCls}
              >
                <Icon name={n.icon} /> {n.label}
                {n.plan && <PlanBadge plan={n.plan} className="ml-auto rounded px-1 py-px text-[9px]" />}
              </NavLink>
            ))}
            {canPurchase && <OtherLinks />}
            {canPurchase && !isPro(profile) && (
              <NavLink
                to="/pro"
                onClick={() => setMoreOpen(false)}
                className="mt-2 flex items-center gap-2 rounded-xl bg-amber-soft px-3 py-2.5 text-sm font-semibold text-amber"
              >
                <Icon name="crown" /> Passar a PRO
              </NavLink>
            )}
            <button
              onClick={signOut}
              className="mt-2 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-loss hover:bg-loss-soft"
            >
              <Icon name="logout" /> Terminar sessão
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
