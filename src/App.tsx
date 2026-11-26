import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Layout from "./components/Layout";
import { NewPassword } from "./components/NewPassword";
import { Onboarding } from "./components/Onboarding";
import { PlanEnded, PlanEnding } from "./components/PlanEnded";
import { WhatsNew } from "./components/WhatsNew";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { DataProvider } from "./context/DataContext";
import { SingleBetHost } from "./components/SingleBet";
import { hasSupabase } from "./lib/supabase";
import { EMBED } from "./lib/embed";
import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { AdminGate, ProGate } from "./components/ProGate";
import { ChatWidget } from "./components/Chat";
import { trackView } from "./lib/track";
import { SkeletonList } from "./components/ui";
import Bets from "./pages/Bets";
import Dashboard from "./pages/Dashboard";
import Login from "./pages/Login";
import Settings from "./pages/Settings";

// Páginas pesadas carregadas à parte (menos JS no primeiro acesso).
const Games = lazy(() => import("./pages/Games"));
const Multiples = lazy(() => import("./pages/Multiples"));
const Predictions = lazy(() => import("./pages/Predictions"));
const ValueBets = lazy(() => import("./pages/ValueBets"));
const LivePlan = lazy(() => import("./pages/LivePlan"));
const LiveEntry = lazy(() => import("./pages/LiveEntry"));
const Builder = lazy(() => import("./pages/Builder"));
const Alerts = lazy(() => import("./pages/Alerts"));
const Diagnosis = lazy(() => import("./pages/Diagnosis"));
const Admin = lazy(() => import("./pages/Admin"));
const Support = lazy(() => import("./pages/Support"));
const Community = lazy(() => import("./pages/Community"));
const Pro = lazy(() => import("./pages/Pro"));
const Craques = lazy(() => import("./pages/Craques"));
const Carreira = lazy(() => import("./pages/Carreira"));
const Privacy = lazy(() => import("./pages/Privacy"));
const BankEvolution = lazy(() => import("./pages/BankEvolution"));
const Premium = lazy(() => import("./pages/Premium"));

const page = (el: ReactNode) => (
  <Suspense
    fallback={
      <div className="mx-auto max-w-5xl">
        <SkeletonList rows={5} />
      </div>
    }
  >
    {el}
  </Suspense>
);
const pro = (title: string, hint: string, el: ReactNode, min: 1 | 2 | 3 = 1) =>
  page(
    <ProGate title={title} hint={hint} min={min}>
      {el}
    </ProGate>,
  );

function Shell() {
  const { session, loading, recovery } = useAuth();
  const { pathname } = useLocation();
  // Tráfego: cada página vista (também o login e a privacidade); o painel dividido não conta.
  useEffect(() => {
    if (!EMBED && !loading && hasSupabase) trackView(session ? pathname : pathname === "/privacidade" ? pathname : "/login");
  }, [pathname, loading, session]);
  if (!hasSupabase)
    return (
      <p className="p-8 text-loss">
        Falta configurar VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no ficheiro
        .env.
      </p>
    );
  if (loading)
    return (
      <div className="grid min-h-screen place-items-center text-sub">
        A carregar…
      </div>
    );
  // Pública: é o URL da política de privacidade na App Store.
  if (pathname === "/privacidade") return page(<Privacy />);
  if (!session) return <Login />;

  return (
    <DataProvider>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="banca" element={<Bets />} />
          <Route path="evolucao" element={page(<BankEvolution />)} />
          <Route path="premium" element={page(<Premium />)} />
          <Route path="definicoes" element={<Settings />} />
          <Route path="jogos" element={page(<Games />)} />
          <Route path="multiplas" element={page(<Multiples />)} />
          <Route
            path="previsoes"
            element={pro(
              "Previsões",
              "Probabilidades de Poisson para cada mercado dos próximos jogos.",
              <Predictions />,
              3,
            )}
          />
          <Route
            path="value-bets"
            element={pro(
              "Value Bets",
              "Odds das casas acima da odd justa do modelo.",
              <ValueBets />,
              3,
            )}
          />
          <Route
            path="construtor"
            element={pro(
              "Construtor de Múltiplas",
              "Múltiplas sugeridas com odds reais e critérios estatísticos.",
              <Builder />,
            )}
          />
          <Route
            path="live"
            element={pro(
              "Planeamento",
              "Filtra os jogos pelo perfil de golos das equipas.",
              <LivePlan />,
              3,
            )}
          />
          <Route
            path="planeamento-live"
            element={pro(
              "Planeamento Live",
              "Os jogos com melhor perfil para entrar ao vivo em golos, amarelos e cantos.",
              <LiveEntry />,
              3,
            )}
          />
          <Route
            path="bots"
            element={pro(
              "Bots",
              "Bots que vigiam os jogos ao vivo e avisam no Telegram. Incluídos nos planos MASTER e ELITE.",
              <Alerts />,
              2,
            )}
          />
          <Route path="tips" element={<Navigate to="/admin/tips" replace />} />
          <Route
            path="diagnostico"
            element={pro(
              "Diagnóstico",
              "Descobre onde ganhas, onde perdes e quando entras em tilt.",
              <Diagnosis />,
            )}
          />
          <Route path="admin" element={page(<AdminGate><Admin /></AdminGate>)} />
          <Route path="admin/:tab" element={page(<AdminGate><Admin /></AdminGate>)} />
          <Route path="comunidade" element={page(<Community />)} />
          <Route path="apoio" element={page(<Support />)} />
          <Route path="pro" element={page(<Pro />)} />
          <Route path="craques" element={page(<Craques />)} />
          <Route path="carreira" element={page(<Carreira />)} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      {!EMBED && (recovery ? <NewPassword /> : <Onboarding />)}
      {!EMBED && !recovery && <PlanEnded />}
      {!EMBED && !recovery && <PlanEnding />}
      {!EMBED && !recovery && <WhatsNew />}
      {!EMBED && !recovery && <ChatWidget />}
      <SingleBetHost />
    </DataProvider>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}
