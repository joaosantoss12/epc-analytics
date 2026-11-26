import { Link } from 'react-router-dom';
import { Figure, shot, Steps, type Shot } from '../components/Guide';
import { PAGES } from '../components/pageGuides';
import { Icon, type IconName } from '../components/Icon';
import { ThemeMenu } from '../components/ThemeMenu';
import { useData } from '../context/DataContext';
import { canPurchase } from '../lib/native';
import { isPro } from '../lib/types';
import { PlanBadge } from '../components/ui';
import { TutorialVideo } from '../components/TutorialVideo';


interface Feature {
  icon: IconName;
  title: string;
  steps: string[];
  shot?: Shot;
  to?: string;
}

const FEATURES: Feature[] = [
  {
    icon: 'sparkles',
    title: 'Análise com IA num jogo',
    steps: [
      'Abre um jogo e vai à Previsão: “Antevisão com IA” antes do jogo, “Análise com IA” ao vivo.',
      'A IA lê as estatísticas, a forma, a classificação e as odds, explica o que espera e escolhe até 4 apostas com o porquê.',
      'Em Mercados podes pedir à IA para avaliar só um mercado (por exemplo cantos ou ambas marcam).',
      'Se alguém já analisou o jogo há pouco, vês essa análise sem gastar a tua. Por dia: 1 no gratuito e no PRO, 3 no MASTER e 5 no ELITE.',
    ],
    shot: shot('jogo', 'Detalhe de um jogo ao vivo com a Previsão', 650),
    to: '/jogos',
  },
  {
    icon: 'ticket',
    title: 'Registar uma aposta a partir de um jogo',
    steps: ['Abre o jogo em Jogos.', 'Carrega em “Registar aposta”.', 'Equipas, logos e competição já vêm preenchidos: falta o mercado, a odd e a stake.'],
    shot: shot('jogo-pre', 'Detalhe do jogo com o botão Registar aposta', 650),
    to: '/jogos',
  },
  {
    icon: 'filter',
    title: 'Filtrar e exportar apostas',
    steps: ['Na Banca, desce até “Apostas”.', 'Usa as abas (Ganhas, Perdidas, Pendentes), a pesquisa ou “Filtros” para datas, mercados, casas, odds e dias da semana.', '“CSV” e “PDF” exportam exatamente o que estás a ver.'],
    shot: shot('banca-filtros', 'Janela de filtros das apostas'),
    to: '/banca',
  },
  {
    icon: 'layers',
    title: 'Montar uma múltipla com o boletim',
    steps: ['Em Jogos, Previsões, Value Bets ou Construtor, carrega em “+ Múltipla”.', 'O boletim guarda as seleções enquanto navegas.', 'Em Múltiplas escolhes a stake e registas na banca.'],
    to: '/multiplas',
  },
  {
    icon: 'calendar',
    title: 'Últimos jogos por competição',
    steps: ['No Pré-jogo de um jogo, vês a forma recente das duas equipas.', 'Filtra por Casa/Fora e escolhe uma ou várias competições (liga, taças, Europa, amigáveis).', 'As médias são recalculadas só com os jogos escolhidos.'],
  },
  {
    icon: 'star',
    title: 'Favoritos',
    steps: ['Carrega na estrela de uma liga, equipa ou sugestão.', 'Os favoritos aparecem primeiro e podes filtrar só por eles (“Só favoritos”).', 'Geres tudo em Definições.'],
    to: '/definicoes',
  },
  {
    icon: 'columns',
    title: 'Ecrã dividido',
    steps: ['No computador, carrega em “Ecrã dividido” no menu.', 'Abres uma segunda página ao lado, por exemplo Jogos e Banca ao mesmo tempo.'],
    shot: shot('menu', 'Menu lateral com Ecrã dividido e Instalar app', 650),
  },
  {
    icon: 'download',
    title: 'Instalar a app',
    steps: ['Android: “Instalar app” no menu descarrega a app.', 'iPhone: no Safari, Partilhar → “Adicionar ao ecrã principal”.', 'A conta e os dados são os mesmos em todo o lado.'],
  },
  {
    icon: 'send',
    title: 'Notificações e Telegram',
    steps: ['Os teus Bots avisam-te na app e no telemóvel.', 'Em Definições → Telegram ligas a tua conta para receberes os alertas também lá.'],
    to: '/definicoes',
  },
  {
    icon: 'send',
    title: 'Pedir ajuda',
    steps: ['No menu, carrega em Apoio e depois em “Novo pedido”.', 'Escreve o que se passa: a primeira linha fica como assunto.', 'Recebes a resposta no mesmo chat; podes responder até o pedido ficar resolvido.'],
    to: '/apoio',
  },
];

function goTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

export default function Dashboard() {
  const { profile } = useData();
  const showPro = canPurchase && !isPro(profile);

  return (
    <div className="mx-auto max-w-[calc(24rem_+_70%)] space-y-10 pb-10">
      <TutorialVideo />
      {/* Boas-vindas */}
      <section className="card relative overflow-hidden p-6 sm:p-8">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(600px_300px_at_90%_-20%,rgba(245,179,0,0.14),transparent)]" />
        <img
          src="/epc-logo.png"
          alt="EPC"
          width={366}
          height={320}
          className="pointer-events-none absolute right-6 top-1/2 hidden h-40 w-auto -translate-y-1/2 drop-shadow-[0_10px_40px_rgba(245,179,0,0.25)] md:block lg:right-10 lg:h-48"
        />
        <ThemeMenu className="!absolute right-3 top-3 z-10 hidden lg:block" />
        <div className="relative md:pr-48 lg:pr-60">
          <img src="/epc-logo.png" alt="" width={366} height={320} className="mb-4 h-16 w-auto md:hidden" />
          <p className="text-xs font-bold uppercase tracking-widest text-amber">Uma ferramenta da EPC</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
            Bem-vindo à EPC Analytics{profile?.nickname ? `, ${profile.nickname}` : ''}
          </h1>
          <p className="mt-3 max-w-2xl leading-relaxed text-sub">
            Aqui organizas a tua banca, lês os jogos com números e recebes alertas ao vivo. Esta página explica o que é a EPC Analytics e mostra, com exemplos, como usar cada parte do site.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link to="/banca" className="btn-primary">
              <Icon name="wallet" className="h-4 w-4" /> Ir para a Banca
            </Link>
            <button type="button" className="btn-ghost" onClick={() => goTo('primeiros-passos')}>
              <Icon name="book" className="h-4 w-4" /> Primeiros passos
            </button>
          </div>
        </div>
      </section>

      {/* EPC */}
      <section id="epc" className="scroll-mt-20 lg:scroll-mt-6 space-y-4">
        <h2 className="text-xl font-extrabold">O que é a EPC</h2>
        <p className="max-w-3xl leading-relaxed text-sub">
          A <strong className="text-fg">EPC — El Pedrito Company</strong> é a empresa por trás desta app e da comunidade El Pedrito: tips, análise e conteúdo sobre apostas desportivas. A app EPC
          nasceu para dar à comunidade as ferramentas que usamos no dia a dia: registar cada aposta, medir os resultados com honestidade e decidir com dados em vez de palpites.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            { icon: 'wallet' as IconName, title: 'Disciplina', text: 'Uma banca bem registada é o primeiro passo para apostar com cabeça.' },
            { icon: 'chart' as IconName, title: 'Números', text: 'Modelos, estatística e histórico real, sempre com o acerto à vista.' },
            { icon: 'users' as IconName, title: 'Comunidade', text: 'Rankings e desafios só com percentagens. Ninguém vê os teus valores.' },
          ].map((v) => (
            <div key={v.title} className="card p-4">
              <div className="flex items-center gap-2 font-semibold">
                <Icon name={v.icon} className="h-5 w-5 text-amber" /> {v.title}
              </div>
              <p className="mt-1.5 text-sm text-sub">{v.text}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-dim">A EPC Analytics não é uma casa de apostas e não processa apostas. Joga com responsabilidade. +18</p>
      </section>

      {/* Primeiros passos */}
      <section id="primeiros-passos" className="scroll-mt-20 lg:scroll-mt-6 space-y-4">
        <h2 className="text-xl font-extrabold">Primeiros passos</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {[
            { n: 1, title: 'Cria a tua banca', text: 'Na Banca, “Gerir banca”: dá-lhe um nome, o valor inicial e, se quiseres, uma meta.', to: '/banca' },
            { n: 2, title: 'Regista as apostas', text: '“Nova aposta” na Banca, ou “Registar aposta” diretamente num jogo.', to: '/banca' },
            { n: 3, title: 'Acompanha a evolução', text: 'Lucro, ROI, taxa de acerto e o gráfico da banca atualizam-se sozinhos.', to: '/banca' },
          ].map((s) => (
            <Link key={s.n} to={s.to} className="card group p-4 transition-colors hover:border-amber/40">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-amber text-sm font-extrabold text-ink">{s.n}</span>
              <p className="mt-3 font-semibold group-hover:text-amber">{s.title}</p>
              <p className="mt-1 text-sm text-sub">{s.text}</p>
            </Link>
          ))}
        </div>
        {showPro && (
          <div className="card flex flex-wrap items-center justify-between gap-3 border-amber/30 p-4">
            <p className="text-sm text-sub">
              Ferramentas pagas: <PlanBadge plan="pro" /> em todos os planos (PRO, MASTER e ELITE), <PlanBadge plan="master" /> no MASTER e no ELITE, <PlanBadge plan="elite" /> só no ELITE.
            </p>
            <Link to="/pro" className="btn-ghost text-sm">
              <Icon name="crown" className="h-4 w-4" /> Ver os planos
            </Link>
          </div>
        )}
      </section>

      {/* Índice */}
      <nav aria-label="Índice do guia" className="card p-4">
        <p className="mb-3 text-xs font-bold uppercase tracking-widest text-dim">Tutoriais das páginas</p>
        <div className="flex flex-wrap gap-2">
          {PAGES.map((p) => (
            <button key={p.id} type="button" onClick={() => goTo(p.id)} className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-line px-2.5 text-sm text-sub hover:border-amber/40 hover:text-fg">
              <Icon name={p.icon} className="h-4 w-4" /> {p.title}
              {p.plan && <PlanBadge plan={p.plan} />}
            </button>
          ))}
          <button type="button" onClick={() => goTo('funcionalidades')} className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-amber/40 px-2.5 text-sm text-amber hover:bg-amber-soft">
            <Icon name="sparkles" className="h-4 w-4" /> Funcionalidades
          </button>
        </div>
      </nav>

      {/* Páginas */}
      <div className="space-y-12">
        {PAGES.map((p) => (
          <section key={p.id} id={p.id} className="scroll-mt-20 lg:scroll-mt-6 space-y-4" aria-labelledby={`${p.id}-t`}>
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-soft text-amber">
                  <Icon name={p.icon} className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h2 id={`${p.id}-t`} className="flex items-center gap-2 text-xl font-extrabold">
                    {p.title} {p.plan && <PlanBadge plan={p.plan} />}
                  </h2>
                  <p className="mt-0.5 max-w-2xl text-sm leading-relaxed text-sub">{p.intro}</p>
                </div>
              </div>
              <Link to={p.to} className="btn-ghost text-sm">
                Abrir página <Icon name="arrowRight" className="h-4 w-4" />
              </Link>
            </header>
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:items-start">
              <div className="card p-4">
                <p className="mb-3 text-xs font-bold uppercase tracking-widest text-dim">Como usar</p>
                <Steps steps={p.steps} />
              </div>
              <div className="space-y-3">
                {p.shots.map((s) => (
                  <Figure key={s.src} s={s} />
                ))}
              </div>
            </div>
          </section>
        ))}
      </div>

      {/* Funcionalidades */}
      <section id="funcionalidades" className="scroll-mt-20 lg:scroll-mt-6 space-y-4">
        <div>
          <h2 className="text-xl font-extrabold">Funcionalidades</h2>
          <p className="mt-0.5 text-sm text-sub">Pequenos truques que poupam tempo.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {FEATURES.map((f) => (
            <article key={f.title} className="card flex flex-col gap-4 p-4">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-amber-soft text-amber">
                  <Icon name={f.icon} className="h-[18px] w-[18px]" />
                </span>
                <h3 className="font-bold">{f.title}</h3>
              </div>
              <Steps steps={f.steps} />
              {f.shot && <Figure s={f.shot} />}
              {f.to && (
                <Link to={f.to} className="mt-auto inline-flex items-center gap-1 self-start text-sm font-semibold text-amber hover:underline">
                  Experimentar <Icon name="arrowRight" className="h-4 w-4" />
                </Link>
              )}
            </article>
          ))}
        </div>
      </section>

      <p className="text-center text-xs text-dim">As imagens deste guia usam dados fictícios.</p>
    </div>
  );
}
