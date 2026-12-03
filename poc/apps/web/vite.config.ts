import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        rewrite: (caminho) => caminho.replace(/^\/api/, ''),
      },
      // o Verify serve sob /v1/verify; mesma origem da tela, para o cookie do SDK
      '/v1/verify': {
        target: new URL(process.env.VERIFY_URL ?? 'http://localhost:8192').origin,
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/setup-testes.ts'],
  },
});
