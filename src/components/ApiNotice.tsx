/**
 * Avisos de erro ou de dados antigos das APIs de futebol: deixaram de aparecer aos utilizadores (quando a fonte falha
 * fica o que estava guardado, sem aviso). Fica o componente para não mexer em todas as páginas que o usam.
 */
export function ApiNotice(_: { error?: string; stale?: boolean }) {
  return null;
}
