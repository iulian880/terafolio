import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/main.ts', 'src/migrate.ts', 'src/db/bootstrap.ts'],
  outDir: 'dist',
  clean: true,
  target: 'node26',
  format: ['esm'],
  splitting: false,
  noExternal: ['@terafolio/shared'],
});
