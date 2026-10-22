import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

/**
 * One flat config for the whole workspace. Packages run `eslint .` and ESLint
 * walks up to find this file, so there is a single place to argue about rules.
 *
 * The rules that matter here are not stylistic. They are the ones that catch
 * the specific mistakes this codebase can afford least: a forgotten await on a
 * database write, a promise passed where a void callback was expected, an
 * unchecked value from a query. Those become silent data bugs in an ERP.
 */
export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-test/**',
      '**/build/**',
      '**/.next/**',
      '**/.turbo/**',
      '**/node_modules/**',
      '**/*.g.dart',
    ],
  },

  js.configs.recommended,

  // Type-aware linting for TypeScript sources. This is the expensive, useful
  // part - it needs a real type checker and cannot run on loose scripts.
  {
    files: ['**/*.ts', '**/*.tsx'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // An unawaited write is a lost write. In a system where every mutation
      // must also emit an audit event in the same transaction, this is the
      // single most costly mistake available.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',

      // Underscore-prefixed arguments are a deliberate signal, not an oversight.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],

      // Type assertions hide the cases this codebase most needs to handle -
      // a missing tenant claim, an absent row. Warn rather than error so a
      // justified assertion can be argued for in review.
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-non-null-assertion': 'warn',
    },
  },

  // The console runs in a browser. Without this, `document` and `window` are
  // undefined identifiers rather than the two objects the whole app is built on.
  {
    files: ['apps/**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser },
    },
  },

  // Node scripts and tests. Not in any tsconfig, so type-aware rules are off.
  {
    files: ['**/*.mjs', '**/*.js', '**/*.cjs'],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },

  // k6 scripts. k6 runs them in its own JavaScript runtime, not Node: these
  // are the globals it provides, and `open` only exists while a script loads.
  {
    files: ['load/**/*.js'],
    ignores: ['load/test/**'],
    languageOptions: {
      globals: { __ENV: 'readonly', __VU: 'readonly', __ITER: 'readonly', open: 'readonly', console: 'readonly' },
    },
  },
);
