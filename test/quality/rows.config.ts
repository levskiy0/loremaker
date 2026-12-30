import {defineConfig} from 'playwright/test';
import studio from '../../playwright.config';

export default defineConfig({
  ...studio,
  testDir: '.',
  testMatch: ['rows.spec.ts','screens.spec.ts','load.spec.ts'],
  outputDir: '../../dist/rows-results'
});
