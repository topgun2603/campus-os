/**
 * Tailwind CSS v4 through PostCSS, which is how Next.js builds CSS (ADR-0023).
 * The theme itself is in app/globals.css, mapped onto the design tokens.
 */
export default {
  plugins: {
    '@tailwindcss/postcss': {},
  },
};
