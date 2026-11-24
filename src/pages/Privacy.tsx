import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { useAuth } from '../context/AuthContext';

/** Email de contacto para pedidos de privacidade (vazio = a linha não aparece). */
const CONTACT = 'elpedritomembros@gmail.com';
const UPDATED = '7 de novembro de 2026';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold text-fg">{title}</h2>
      {children}
    </section>
  );
}

/** Política de privacidade e termos de uso. Pública (sem sessão): é o URL que vai para a App Store. */
export default function Privacy() {
  const { session } = useAuth();
  return (
    <div className="min-h-screen pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)]">
      <div className="mx-auto max-w-2xl space-y-8 px-4 py-10 text-[15px] leading-relaxed text-sub">
        <header className="flex items-center justify-between gap-4">
          <Logo />
          <Link to="/" className="btn-ghost btn-sm min-h-[40px]">
            {session ? 'Voltar à app' : 'Entrar'}
          </Link>
        </header>

        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-fg">Privacidade e termos</h1>
          <p className="mt-2 text-sm text-dim">Atualizado a {UPDATED}.</p>
        </div>

        <Section title="O que é a EPC Analytics">
          <p>
            A EPC Analytics é uma ferramenta para organizares a tua banca de apostas desportivas e veres estatística dos jogos. Não é uma casa de apostas: não
            aceita apostas nem dinheiro para apostar. É só para maiores de 18 anos.
          </p>
        </Section>

        <Section title="Que dados guardamos">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <b className="text-fg">Conta:</b> email e, se entrares com Google ou Apple, o nome que esses serviços partilham. Com a Apple podes esconder o
              email verdadeiro.
            </li>
            <li>
              <b className="text-fg">O que tu registas:</b> apostas, listas (casas, estratégias, competições, mercados), favoritos, quadros táticos, regras
              de alertas, preferências e o progresso nos jogos da app.
            </li>
            <li>
              <b className="text-fg">Perfil:</b> alcunha, equipa favorita e, se escolheres tornar a banca pública, as estatísticas dessa banca ficam visíveis
              para outros utilizadores.
            </li>
            <li>
              <b className="text-fg">Telegram (opcional):</b> se ligares o bot, guardamos o identificador da conversa para te enviar os alertas.
            </li>
            <li>
              <b className="text-fg">Notificações no browser (opcional):</b> o endereço de envio que o browser cria quando as ativas.
            </li>
            <li>
              <b className="text-fg">Subscrição PRO:</b> o estado e a data de fim. Os dados de pagamento ficam no Stripe; nós não vemos o cartão.
            </li>
          </ul>
          <p>Não usamos publicidade, não vendemos dados e não seguimos a tua atividade noutras apps ou sites.</p>
        </Section>

        <Section title="Para que servem">
          <p>Só para o serviço funcionar: entrar na conta, guardar e mostrar os teus dados, enviar os alertas que configuraste e gerir a subscrição.</p>
        </Section>

        <Section title="Quem trata os dados por nós">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <b className="text-fg">Supabase</b>: base de dados, autenticação e servidores.
            </li>
            <li>
              <b className="text-fg">Vercel</b>: alojamento do site.
            </li>
            <li>
              <b className="text-fg">Stripe</b>: pagamentos da subscrição (só quando compras no site).
            </li>
            <li>
              <b className="text-fg">Google e Apple</b>: só se usares o login com essas contas.
            </li>
            <li>
              <b className="text-fg">Telegram</b>: só se ligares o bot de alertas.
            </li>
          </ul>
          <p>
            Os dados dos jogos vêm de fornecedores de estatística desportiva e a análise por IA recebe apenas dados dos jogos; nenhum deles recebe dados
            teus.
          </p>
        </Section>

        <Section title="Durante quanto tempo">
          <p>Enquanto tiveres conta. Quando a apagas, os teus dados são apagados de imediato.</p>
        </Section>

        <Section title="Os teus direitos">
          <p>
            Podes ver e corrigir os teus dados na app, exportar as apostas (CSV) na Gestão de Banca e apagar a conta a qualquer momento em{' '}
            <b className="text-fg">Definições → Apagar conta</b>. Isso apaga a conta e todos os dados e cancela a subscrição, se houver. Tens também os
            direitos do RGPD (acesso, retificação, apagamento, portabilidade e oposição) e podes apresentar queixa à CNPD.
          </p>
          {CONTACT && (
            <p>
              Contacto:{' '}
              <a href={`mailto:${CONTACT}`} className="text-amber underline underline-offset-2">
                {CONTACT}
              </a>
            </p>
          )}
        </Section>

        <Section title="Termos de uso">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Tens de ter 18 anos ou mais.</li>
            <li>As previsões, probabilidades e alertas são estimativas estatísticas. Não garantem lucro e não são aconselhamento financeiro.</li>
            <li>És responsável pelas tuas apostas. Aposta com responsabilidade e só o que podes perder.</li>
            <li>Não uses o serviço para fins ilegais nem tentes contornar os limites da conta.</li>
          </ul>
          <p>
            Se o jogo deixar de ser diversão, pede ajuda: em Portugal, o SICAD (linha 1414) e o Serviço de Regulação e Inspeção de Jogos permitem a
            autoexclusão.
          </p>
        </Section>
      </div>
    </div>
  );
}
