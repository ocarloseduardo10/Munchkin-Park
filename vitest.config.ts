import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 15000,
    hookTimeout: 10000,
    // Silencia logs de erro esperados nos testes (console.error das rotas).
    silent: true,
    // Arquivos de setup (não usamos ainda, mas mantemos a estrutura).
    setupFiles: [],
  },
});
