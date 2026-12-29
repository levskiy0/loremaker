import {defineConfig} from 'playwright/test';

export default defineConfig({
  testDir:'test/ui',
  testMatch:'**/*.spec.ts',
  outputDir:'dist/browser-results',
  workers:1,
  timeout:30000,
  use:{trace:'off',video:'off'},
  projects:[{name:'browser'}, {name:'electron'}]
});
