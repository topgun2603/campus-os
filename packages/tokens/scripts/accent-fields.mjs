/**
 * Which token each field of an accent palette overrides.
 *
 * tokens.json writes the six accents with short field names (`base`, `deep`,
 * `darkInk`...) because they are written six times over. This is where those
 * names mean something, and it is shared: build-css.mjs turns the paths into
 * custom properties under [data-accent], build-dart.mjs into
 * `CosTokens.withAccent`. One table, so a school's teal and a flavour's plum
 * repaint the same five things on a screen and in the console.
 *
 * The field is the light value; `dark` + the field, capitalised, is the dark
 * one (`base` / `darkBase`).
 */
export const ACCENT_FIELDS = {
  base: 'color.accent.indigo',
  deep: 'color.accent.indigoDeep',
  selectedBg: 'pill.selected.bg',
  selectedInk: 'pill.selected.ink',
  ink: 'color.surface.ink',
};

/** 'base' -> 'darkBase' */
export const darkField = (field) => `dark${field[0].toUpperCase()}${field.slice(1)}`;
