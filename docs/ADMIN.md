# Painel de administração (`/admin`)

Só é visível para contas com `profiles.is_admin = true`. Ver [BACKEND.md](BACKEND.md#administradores) para saber como dar acesso.

| Separador | O que permite |
|---|---|
| **Utilizadores** | Ver as contas em três vistas: cartões, tabela ou compacta. Filtrar por plano, admins, data de registo, "Compraram" e "Plano de oferta". Dar ou retirar planos à mão. Adicionar tempo a um plano (no Stripe, prolonga o `trial_end`). Enviar email (BCC, com anexos) às contas filtradas |
| **Apoio** | Responder aos pedidos de apoio (tickets) dos utilizadores |
| **Preços** | Ver e alterar os preços dos planos por período |
| **Premium** | Criar, editar e apagar "Apostas Premium" e definir o preço |
| **Tips do modelo** | Histórico e desempenho das tips do motor e da IA. Adicionar tips do chat ao histórico e alterar o estado à mão |
| **Tráfego** | Visitas, páginas e pessoas (filtra bots) |

## Tarefas operacionais frequentes

- **Dar um plano grátis a alguém:** Admin → Utilizadores → escolher a conta → definir o plano e a data de fim.
- **Prolongar uma subscrição paga:** Admin → Utilizadores → "adicionar tempo".
- **Publicar uma novidade na app:** acrescentar uma entrada no topo de `src/lib/updates.ts`, com um `id` maior do que o anterior. Aparece uma vez a cada utilizador no modal "Novidades".
- **Mudar o tema sazonal:** os temas (Neve, Natal, Halloween) estão em `src/lib/theme.ts`. Cada utilizador escolhe o seu no menu do canto superior direito.
- **Consumo da API de futebol:** ver as tabelas `api_usage` e `api_cache` no Supabase. O teto diário é definido em `APIFOOTBALL_DAILY_LIMIT`.
- **Reabrir as vendas:** ver [PAGAMENTOS.md](PAGAMENTOS.md#vendas-fechadas--como-reabrir).
