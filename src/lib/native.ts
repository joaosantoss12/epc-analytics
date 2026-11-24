// Ponte com a app nativa (Capacitor). No site tudo isto é falso/sem efeito.
import { Capacitor, registerPlugin } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
export const isIOSApp = isNative && Capacitor.getPlatform() === 'ios';

/**
 * Compras e links para fora. Na app de iOS não há preços, botões de compra nem links para outros sites
 * (regra 3.1.1 da App Store): o PRO comprado no site funciona na app.
 */
export const canPurchase = !isIOSApp;

/** Site público (para links que têm de abrir fora da app, ex.: política de privacidade). */
export const SITE_URL = 'https://epc-analytics-app.vercel.app';

/** Para onde voltam o login com Google e os links dos emails, dentro da app. */
export const AUTH_CALLBACK = 'app.stakely://auth-callback';

/** URL de retorno do login/links de email: a app nativa usa o esquema próprio; o site, o próprio endereço. */
export const authRedirect = () => (isNative ? AUTH_CALLBACK : window.location.origin);

interface AppleSignInPlugin {
  authorize(opts: { nonce: string }): Promise<{ identityToken: string; authorizationCode: string; givenName: string; familyName: string; email: string }>;
}
/** Plugin local em ios/App/App/SceneDelegate.swift. */
export const AppleSignIn = registerPlugin<AppleSignInPlugin>('AppleSignIn');
