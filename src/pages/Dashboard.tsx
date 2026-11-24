import { Link } from 'react-router-dom';
import { Figure, shot, Steps, type Shot } from '../components/Guide';
import { Icon, type IconName } from '../components/Icon';
import { useData } from '../context/DataContext';
import { canPurchase } from '../lib/native';
import { isPro, type PaidPlan } from '../lib/types';
import { PlanBadge } from '../components/ui';

interface PageGuide {
  id: string;
  to: string;
  icon: IconName;
  title: string;
  plan?: PaidPlan;
  intro: string;
  steps: string[];
  shots: Shot[];
}

const PAGES: PageGuide[] = [
  {
    id: 'banca',
    to: '/banca',
    icon: 'wallet',
    title: 'Banca',
    intro: 'O centro da EPC Analytics: o resumo da tua banca e a lista de todas as apostas. A gestão de banca é grátis para sempre.',
    steps: [
      'Em “Gerir banca” crias uma ou mais bancas, com valor inicial, meta e depósitos ou levantamentos.',
      'Em “Nova aposta” registas simples, múltiplas, BetBuilders ou apostas em jogadores. Ao lado do mercado escolhes PRE (pré-jogo) ou LIVE (ao vivo).',
      'Os períodos (Sempre, 7 dias, 30 dias, Este mês, Este ano) mudam as estatísticas do topo.',
      'Mais abaixo tens a lista de apostas (pré-jogo com risco azul, ao vivo com risco amarelo). Clica com o botão direito numa aposta para a marcar como ganha, perdida ou anulada sem a abrir.',
      'A meta, o gráfico de evolução, os rankings e o calendário estão em “Evolução Banca” (vê abaixo).',
      'Nas Definições ficas só com os mercados que usas: os que escreves ficam guardados e podes tirar os predefinidos.',
    ],
    shots: [shot('banca', 'Resumo da banca com lucro, ROI, meta e evolução'), shot('banca-nova', 'Formulário de nova aposta'), shot('banca-lista', 'Lista de apostas com resultados e lucro')],
  },
  {
    id: 'evolucao',
    to: '/evolucao',
    icon: 'trendUp',
    title: 'Evolução Banca',
    intro: 'Como a tua banca evoluiu, onde ganhas e perdes e o calendário de resultados. Usa as apostas que registas na Banca.',
    steps: [
      'Escolhe a banca e o período no topo: tudo o que está na página muda com eles.',
      'O gráfico mostra o saldo aposta a aposta, com o eixo ajustado à variação para se ver bem cada subida e descida.',
      'A meta mostra quanto falta para o objetivo que definiste em “Gerir banca”.',
      'Os rankings dizem em que mercados, casas e competições ganhas e perdes mais.',
      'No calendário cada dia tem a cor do resultado: toca num dia para ver as apostas dele.',
    ],
    shots: [shot('evolucao', 'Evolução da banca com gráfico, rankings e calendário')],
  },
  {
    id: 'jogos',
    to: '/jogos',
    icon: 'ball',
    title: 'Jogos',
    intro: 'Resultados, eventos e previsões de todas as ligas, das principais às taças e provas europeias. Toca num jogo para abrir o detalhe.',
    steps: [
      'Escolhe o dia e filtra por liga; os jogos ao vivo aparecem primeiro.',
      'No detalhe tens Pré-jogo, Análise, Tabela, Eventos, Estatísticas e Onzes. Ao vivo, eventos e estatísticas atualizam-se a cada 10 segundos.',
      'No Pré-jogo há também onde ver o jogo, ausências, meteorologia, treinadores, rivais, transferências, equipa da semana e tabela ao vivo.',
      'Ao lado, a Previsão do modelo tem Resumo, Ao vivo, Jogadores, Mercados e Histórico, com probabilidades, odd justa e as melhores apostas.',
      'A Antevisão com IA (antes do jogo) e a Análise com IA (ao vivo) explicam o jogo e escolhem até 4 apostas.',
      'O botão “Registar aposta” abre o formulário já preenchido com as equipas e a competição.',
    ],
    shots: [shot('jogos', 'Lista de jogos do dia'), shot('jogo', 'Detalhe de um jogo ao vivo com a Previsão', 650)],
  },
  {
    id: 'multiplas',
    to: '/multiplas',
    icon: 'layers',
    title: 'Múltiplas',
    intro: 'O teu boletim. Junta seleções vindas dos Jogos, das Previsões e do Construtor, ou escreve-as à mão.',
    steps: [
      'Cada “+ Múltipla” noutras páginas adiciona a seleção ao boletim.',
      'Ajusta odds, remove seleções ou adiciona uma à mão (jogo, mercado e odd).',
      'Escolhe a stake e o tipo: múltipla simples ou sistema (por exemplo 2/3).',
      '“Registar na banca” guarda a aposta com o lucro e o retorno potenciais.',
    ],
    shots: [shot('multiplas', 'Boletim com três seleções e cálculo da múltipla')],
  },
  {
    id: 'previsoes',
    to: '/previsoes',
    icon: 'sparkles',
    title: 'Previsões',
    plan: 'elite',
    intro: 'Um modelo estatístico (Dixon-Coles) calcula a probabilidade de cada resultado e a odd justa de cada mercado.',
    steps: [
      'Filtra por ligas e período; alterna entre Próximos jogos, Equipas e Árbitros.',
      'Cada cartão mostra 1X2, xG esperado e as apostas com mais confiança, com a odd da tua casa.',
      'O acerto do modelo nos jogos já analisados aparece no topo, para saberes quanto confiar.',
    ],
    shots: [shot('previsoes', 'Cartões de previsão com probabilidades e apostas sugeridas')],
  },
  {
    id: 'value-bets',
    to: '/value-bets',
    icon: 'gem',
    title: 'Value Bets',
    plan: 'elite',
    intro: 'Mostra as odds que estão acima da odd justa do modelo, ou seja, onde a casa paga mais do que devia.',
    steps: [
      'Define o valor mínimo e o intervalo de odds com os controlos deslizantes.',
      'Cada sugestão traz o valor (%), a stake recomendada (¼ Kelly) e a confiança.',
      'Carrega em “+ Múltipla” para levar a seleção para o boletim.',
    ],
    shots: [shot('value-bets', 'Lista de value bets com valor e stake')],
  },
  {
    id: 'live',
    to: '/live',
    icon: 'activity',
    title: 'Planeamento',
    plan: 'elite',
    intro: 'Encontra os jogos certos para entrar ao vivo, com base no que as equipas fazem esta época.',
    steps: [
      'Ajusta os filtros (mais de 2.5, ambas marcam, golo na 1.ª parte, cantos, cartões do árbitro…).',
      'Nos cantos vês o total esperado e as linhas +8.5, +9.5, +10.5 e +4.5 na 1.ª parte.',
      'Os jogos que passam em todos os filtros aparecem em baixo com as percentagens de cada equipa.',
      'Guarda as combinações que usas mais em “Guardar filtro” e limpa tudo com um toque.',
    ],
    shots: [shot('live', 'Filtros de planeamento e jogos encontrados')],
  },
  {
    id: 'planeamento-live',
    to: '/planeamento-live',
    icon: 'zap',
    title: 'Planeamento Live',
    plan: 'elite',
    intro: 'Os jogos do dia com melhor perfil para entrar ao vivo em golos, amarelos e cantos, a partir do que as equipas fizeram esta época.',
    steps: [
      'Escolhe as ligas e o período (hoje, amanhã, 3 ou 7 dias) e, por baixo, o mercado: golos, amarelos ou cantos.',
      'Escolhe a linha (por exemplo +2 golos no jogo ou +0.5 golos na 1.ª parte) e ajusta a média mínima e o mínimo de jogos.',
      'Os jogos encontrados vêm por melhor média ou por hora, com as médias de cada equipa e a % de jogos em que a linha bateu.',
      'Abre um jogo para o seguir ao vivo com a Previsão e a Análise com IA.',
    ],
    shots: [shot('planeamento-live', 'Planeamento Live com os melhores jogos para entrar ao vivo')],
  },
  {
    id: 'construtor',
    to: '/construtor',
    icon: 'zap',
    title: 'Construtor de Múltiplas',
    plan: 'pro',
    intro: 'Gera múltiplas com critérios reais em três passos.',
    steps: [
      'Começa por um perfil rápido (Segura, Golos, Cantos e cartões, Odd alta) ou define tudo à mão.',
      'Escolhe as competições, quando são os jogos e quantos jogos queres na múltipla.',
      '“Gerar 3 múltiplas” mostra alternativas com probabilidade, odd combinada e critérios usados.',
      'Adiciona a que preferires ao boletim ou guarda-a nos favoritos.',
    ],
    shots: [shot('construtor', 'Passos do construtor de múltiplas'), shot('construtor-res', 'Múltiplas geradas com probabilidade e odd')],
  },
  {
    id: 'alertas',
    to: '/bots',
    icon: 'bell',
    title: 'Alertas',
    plan: 'master',
    intro: 'Bots que vigiam os jogos ao vivo pelo marcador e pelo minuto e te avisam na app e no telemóvel.',
    steps: [
      'Carrega em “Novo bot” e define as regras em 4 passos: bot e mercado, onde e quando, ao vivo (minuto e resultado) e notificações.',
      'Edita, duplica ou apaga bots a qualquer momento; o mercado serve para medir a % de acerto de cada bot.',
      'Em “Últimos disparos” vês os jogos que acionaram cada bot.',
      'Na Comunidade há um ranking de bots: clona os melhores para a tua conta ou partilha os teus.',
    ],
    shots: [shot('alertas', 'Lista de bots de alertas')],
  },
  {
    id: 'diagnostico',
    to: '/diagnostico',
    icon: 'stethoscope',
    title: 'Diagnóstico',
    plan: 'pro',
    intro: 'Lê as tuas apostas fechadas e diz-te o que está a correr bem e o que deves corrigir.',
    steps: [
      'Precisa de apostas registadas na Banca; quantas mais, mais fiáveis são as conclusões.',
      'Os pontos fortes e os pontos “a corrigir” vêm com os números que os justificam.',
    ],
    shots: [shot('diagnostico', 'Diagnóstico da banca com conclusões')],
  },
  {
    id: 'comunidade',
    to: '/comunidade',
    icon: 'users',
    title: 'Comunidade',
    intro: 'Ranking das bancas públicas, desafio do mês e troféus. Só se mostram percentagens, nunca valores em euros.',
    steps: [
      'Para entrares no ranking, torna a tua banca pública em Definições.',
      'O ranking pede um mínimo de apostas fechadas e ordena por ROI.',
      'Toca num jogador para ver o perfil público dele.',
      'No ranking de bots vês os bots partilhados com o acerto de cada um e podes cloná-los (MASTER).',
    ],
    shots: [shot('comunidade', 'Ranking da comunidade')],
  },
  {
    id: 'craques',
    to: '/craques',
    icon: 'cards',
    title: 'Craques',
    intro: 'Jogo de cartas com jogadores reais: abre packs, monta o teu onze e joga contra clubes e outros jogadores.',
    steps: [
      'Funda o teu clube (nome e emblema) e recebe o plantel inicial.',
      'Abre packs, melhora o onze e joga para ganhar fichas.',
    ],
    shots: [shot('craques', 'Criação do clube no Craques')],
  },
  {
    id: 'carreira',
    to: '/carreira',
    icon: 'compass',
    title: 'Carreira',
    intro: 'Modo treinador: escolhe um clube real, gere o plantel e o orçamento e cumpre os objetivos da direção.',
    steps: [
      'Escolhe a liga e o clube; cada um tem um objetivo diferente.',
      'Negoceia no mercado de verão e de inverno e gere lesões, cansaço e formação.',
      'Cumpre o objetivo para ganhar a confiança da direção, temporada após temporada.',
    ],
    shots: [shot('carreira', 'Escolha do clube na Carreira')],
  },
  {
    id: 'definicoes',
    to: '/definicoes',
    icon: 'settings',
    title: 'Definições',
    intro: 'O teu perfil e as preferências que mudam o resto do site.',
    steps: [
      'Nickname, liga e equipa favoritas.',
      'Favoritos de ligas e desportos, que aparecem primeiro em todo o lado.',
      'Os teus mercados: os que escreves ficam guardados e podes tirar os predefinidos que não usas.',
      'Banca pública, casa das odds, mostrar valores em euros ou unidades, subscrição e Telegram.',
    ],
    shots: [shot('definicoes', 'Definições de perfil e favoritos')],
  },
  {
    id: 'apoio',
    to: '/apoio',
    icon: 'send',
    title: 'Apoio',
    intro: 'Fala connosco em formato chat: dúvidas, problemas com a conta ou pagamentos, sugestões. Só tu vês os teus pedidos.',
    steps: [
      '“Novo pedido” abre uma conversa: escreve o problema e carrega em Enviar.',
      'A equipa responde como Apoio EPC no mesmo chat; o estado do pedido passa de “A aguardar resposta” a “Aberto”.',
      'Filtra os teus pedidos por estado e toca num para ver a conversa e responder.',
    ],
    shots: [shot('apoio', 'Página de Apoio com a lista de pedidos e a conversa')],
  },
];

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
    steps: ['Os bots de Alertas avisam-te na app e no telemóvel.', 'Em Definições → Telegram ligas a tua conta para receberes os alertas também lá.'],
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
