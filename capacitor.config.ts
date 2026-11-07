import type { CapacitorConfig } from '@capacitor/cli';

/**
 * App iOS (Capacitor): o site compilado (dist/) vai dentro da app; os dados vêm do Supabase.
 * Android continua a ser o APK (TWA) em ../STAKELY-ANDROID.
 */
const config: CapacitorConfig = {
  appId: 'app.stakely',
  appName: 'Stakely',
  webDir: 'dist',
  backgroundColor: '#0B0F1A',
  ios: {
    scheme: 'Stakely',
    contentInset: 'never',
    backgroundColor: '#0B0F1A',
    limitsNavigationsToAppBoundDomains: false,
  },
  plugins: {
    SplashScreen: { launchShowDuration: 600, launchAutoHide: true, backgroundColor: '#0B0F1A', showSpinner: false },
    StatusBar: { style: 'DARK', backgroundColor: '#0B0F1A' },
  },
};

export default config;
