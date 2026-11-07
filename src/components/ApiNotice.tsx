/** Aviso quando a API devolve erro (ex.: plano free sem a época atual) ou dados antigos da cache. */
export function ApiNotice({ error, stale }: { error?: string; stale?: boolean }) {
  if (!error) return null;
  const plan = /plan|season|subscription/i.test(error);
  return (
    <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${stale ? 'border-amber/30 bg-amber-soft text-amber' : 'border-loss/30 bg-loss-soft text-loss'}`}>
      {plan ? (
        <>
          <b>O plano atual da API-Football não cobre estes dados.</b> O plano gratuito só dá acesso às épocas 2022–2024. Passa
          para o plano Pro em api-football.com (ou define <code className="nums">VITE_APIFOOTBALL_SEASON=2024</code> para testar com
          dados antigos).
        </>
      ) : (
        error
      )}
    </div>
  );
}
