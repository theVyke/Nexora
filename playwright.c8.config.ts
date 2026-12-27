import { defineConfig } from '@playwright/test';
import production from './playwright.c1.config';

// C8 usa o mesmo servidor de produção do ensaio de escala, em execução separada.
export default defineConfig({
  ...production,
  testMatch: ['c8-*.spec.ts'],
  outputDir: 'test-results/c8',
  timeout: 120_000,
  use: { ...production.use, actionTimeout: 8_000 },
});
