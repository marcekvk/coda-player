import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Spotify erlaubt nur Loopback-IP-Literale als HTTP-Redirect-URI ("localhost" nicht), daher
  // wird der Dev-Server auf 127.0.0.1 gebunden.
  server: {
    host: '127.0.0.1',
    // Fester Port: Spotify-Redirect im Browser (http://127.0.0.1:5173/) und devUrl von Tauri
    // (src-tauri/tauri.conf.json) hängen daran; ein stilles Ausweichen auf 5174 würde beides
    // brechen (5174 ist außerdem der Loopback-Port der App-Anmeldung).
    port: 5173,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  // Damit Rust-Fehlermeldungen von `tauri dev` nicht von Vite überschrieben werden.
  clearScreen: false,
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    // CSS wird in Tests sonst durch eine leere Datei ersetzt; theme/contrast.test.ts liest index.css als Text (?raw).
    css: { include: [/index\.css/] },
    setupFiles: ['src/test/navigatorLanguage.ts', 'src/test/setup.ts'],
    // Tests dürfen nicht von der lokalen .env (Spotify-Client-ID) abhängen.
    env: { VITE_SPOTIFY_CLIENT_ID: '' },
  },
});
