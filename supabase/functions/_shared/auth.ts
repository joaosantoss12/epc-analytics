// Quem fez o pedido, sem ir ao Auth: todas as funções que usam isto estão com `verify_jwt` ligado, por isso o
// gateway da Supabase já validou a assinatura e a validade do token antes de a função correr. Aqui só se lê o
// conteúdo. (Antes cada pedido chamava /auth/v1/user, e com muita gente ao mesmo tempo era daí que vinham os 504.)

export interface AuthUser {
  id: string;
  email?: string;
}

/** O utilizador com sessão, ou null (sem token, token anónimo ou expirado). */
export function authUser(req: Request): AuthUser | null {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))) as {
      sub?: string;
      role?: string;
      exp?: number;
      email?: string;
    };
    if (claims.role !== 'authenticated' || !claims.sub) return null;
    if (!claims.exp || claims.exp * 1000 < Date.now()) return null;
    return { id: claims.sub, email: claims.email };
  } catch {
    return null;
  }
}
