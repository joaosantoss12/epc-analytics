// Guia de cada página (passos e capturas). Usado no Início (guia completo) e no "?" do cabeçalho de cada página.
import { shot, type Shot } from './Guide';
import type { IconName } from './Icon';
import type { PaidPlan } from '../lib/types';

export interface PageGuide {
  id: string;
  to: string;
  icon: IconName;
  title: string;
  plan?: PaidPlan;
  intro: string;
  steps: string[];
  shots: Shot[];
}

export const PAGES: PageGuide[] = [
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
    title: 'Bots',
    plan: 'master',
    intro: 'Bots que vigiam os jogos ao vivo pelo marcador e pelo minuto e te avisam na app e no telemóvel.',
    steps: [
      'Carrega em “Novo bot” e define as regras em 4 passos: bot e mercado, onde e quando, ao vivo (minuto e resultado) e notificações.',
      'Edita, duplica ou apaga bots a qualquer momento; o mercado serve para medir a % de acerto de cada bot.',
      'Em “Últimos disparos” vês os jogos que acionaram cada bot.',
      'Na Comunidade há um ranking de bots: clona os melhores para a tua conta ou partilha os teus.',
      'Para receberes os alertas no Telegram: em Definições → Telegram carrega em “Abrir @epc_analysis_bot” e, no Telegram, em “Start”. O bot confirma que a conta ficou ligada.',
      'Volta às Definições e carrega em “Já liguei”: a secção passa a “Ligado”. Depois, em cada bot, ativa “Telegram” no passo Notificações.',
    ],
    shots: [
      shot('telegram-desligado', 'Definições → Telegram ainda por ligar: abre o bot', 177),
      shot('telegram-chat', 'No Telegram: Start, conta ligada e os alertas a chegar', 186),
      shot('telegram-ligado', 'Definições → Telegram já ligado', 177),
      shot('alertas', 'Lista de bots de alertas'),
    ],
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
      'No topo: ROI, taxa de acerto, melhor sequência e sequência atual.',
      '“Sorte ou mérito?” mostra o intervalo onde o teu ROI real deve estar (95% de confiança), vitórias reais vs esperadas e a pior queda desde o pico.',
      'Abaixo, o ROI partido por odd, mercado, pré-jogo/ao vivo, tipo, depois de perder, dia da semana, competição, tamanho da stake, volume no dia e estratégia.',
    ],
    shots: [
      shot('diagnostico', 'Resumo (ROI, acerto, sequências) e conclusões'),
      shot('diagnostico-sorte', 'Sorte ou mérito? Intervalo de confiança, vitórias esperadas e pior queda'),
      shot('diagnostico-tabelas', 'Por intervalo de odd, por mercado, pré-jogo vs ao vivo e por tipo'),
      shot('diagnostico-tabelas2', 'Depois de perder, por dia da semana, por competição e tamanho da stake'),
      shot('diagnostico-tabelas3', 'Volume no dia e por estratégia'),
    ],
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

/** Guia da página aberta (o caminho exato ou uma subpágina). */
export const guideFor = (path: string) => PAGES.find((p) => path === p.to || path.startsWith(`${p.to}/`));
