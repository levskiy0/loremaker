import {defineConfig} from 'playwright/test';

export default defineConfig({
  testDir:'test/ui',
  testMatch:'**/*.spec.ts',
  outputDir:'dist/browser-results',
  workers:1,
  timeout:30000,
  // A busy machine answers later, not differently.
  expect:{timeout:Number(process.env.LORE_EXPECT)||(process.env.CI?20000:5000)},
  use:{trace:'off',video:'off'},
  projects:[{name:'browser'}, {name:'electron'}]
});
