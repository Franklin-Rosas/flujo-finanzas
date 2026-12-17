import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.flujofinanzas.app',
  appName: 'Flujo Finanzas',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
