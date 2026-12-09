import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Unique package ID: installable beside the existing WebView-shell APK.
  appId: 'com.motorboy.rcmb.shine',
  appName: 'MotorBoy Shine',
  webDir: 'dist',
  backgroundColor: '#0b0d12',
  loggingBehavior: 'none',
  server: {
    // Keep a secure local origin so Android WebView can grant getUserMedia permissions.
    // The app bundles its web assets; do not set server.url to the remote website here.
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    path: 'android',
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 350,
      launchAutoHide: true,
      backgroundColor: '#0b0d12',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_INSIDE',
      showSpinner: false,
    },
    StatusBar: {
      backgroundColor: '#0b0d12',
      style: 'LIGHT',
      overlaysWebView: false,
    },
    Keyboard: {
      resizeOnFullScreen: true,
    },
  },
};

export default config;
