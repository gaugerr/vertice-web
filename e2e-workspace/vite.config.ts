import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  root: import.meta.dirname,
  // O PWA só fornece o módulo virtual que o app importa; sem service worker aqui.
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({ registerType: 'prompt', injectRegister: null, devOptions: { enabled: false } }),
  ],
  server: { host: '127.0.0.1', port: 4174, strictPort: true, fs: { allow: ['..'] } },
});
