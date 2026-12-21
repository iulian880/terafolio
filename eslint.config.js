import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/.data/**',
      '.superpowers/**',
      'dosare-clienti-server/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['**/*.{ts,tsx,js,jsx,mjs,cjs}'],
    languageOptions: {
      globals: {
        ...globals.es2024,
      },
    },
    rules: {
      'no-alert': 'error',
      'no-restricted-globals': ['error', 'confirm', 'prompt'],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx,js,jsx,mjs,cjs}'],
    ...reactHooks.configs.flat.recommended,
    languageOptions: {
      globals: {
        ...globals.es2024,
        ...globals.browser,
      },
    },
    rules: {
      ...reactHooks.configs.flat.recommended.rules,
      'no-alert': 'error',
      'no-restricted-globals': ['error', 'confirm', 'prompt'],
    },
  },
  {
    files: [
      'apps/api/**/*.{ts,js,mjs,cjs}',
      'apps/e2e/**/*.{ts,js,mjs,cjs}',
      'packages/**/*.{ts,js,mjs,cjs}',
      'scripts/**/*.{ts,js,mjs,cjs}',
      '*.config.{ts,js,mjs,cjs}',
      'apps/*/vite.config.ts',
      'apps/*/vitest.config.ts',
    ],
    languageOptions: {
      globals: {
        ...globals.es2024,
        ...globals.node,
      },
    },
  },
);
