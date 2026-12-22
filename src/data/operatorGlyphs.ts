/**
 * Custom map glyphs per operator.
 *
 * These are original abstract shapes (signal waves, swoosh, chevron, globe)
 * chosen to echo each brand's visual language — actual brand logos are
 * trademarked and must not be reproduced. Markup uses `currentColor` so the
 * same glyph renders white inside map pins and in the operator colour in the
 * sidebar legend.
 */

const JIO_GLYPH = [
  '<circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>',
  '<path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.5" fill="none" stroke="currentColor"/>',
  '<path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.5" fill="none" stroke="currentColor"/>',
  '<path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" fill="none" stroke="currentColor"/>',
  '<path d="M19.1 4.9C23 8.8 23 15.2 19.1 19.1" fill="none" stroke="currentColor"/>',
].join('');

const AIRTEL_GLYPH = [
  '<path d="M5 13.5a7 7 0 0 1 14 0" fill="none" stroke="currentColor"/>',
  '<path d="M8.2 13.5a3.8 3.8 0 0 1 7.6 0" fill="none" stroke="currentColor"/>',
  '<circle cx="12" cy="17" r="1.9" fill="currentColor" stroke="none"/>',
].join('');

const VI_GLYPH = [
  '<path d="M5.5 5.5 12 18.5l6.5-13" fill="none" stroke="currentColor" stroke-width="2.4"/>',
].join('');

const BSNL_GLYPH = [
  '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor"/>',
  '<path d="M4 12h16" fill="none" stroke="currentColor"/>',
  '<ellipse cx="12" cy="12" rx="3.6" ry="8" fill="none" stroke="currentColor"/>',
].join('');

const FALLBACK_GLYPH = [
  '<path d="M12 21V9" fill="none" stroke="currentColor"/>',
  '<path d="M7.2 18.5 12 9l4.8 9.5" fill="none" stroke="currentColor"/>',
  '<path d="M4.5 13.5a9 9 0 0 1 15 0" fill="none" stroke="currentColor"/>',
  '<path d="M7 9a6.8 6.8 0 0 1 10 0" fill="none" stroke="currentColor"/>',
  '<circle cx="12" cy="7" r="1.4" fill="currentColor" stroke="none"/>',
].join('');

const GLYPHS: Record<string, string> = {
  Jio: JIO_GLYPH,
  Airtel: AIRTEL_GLYPH,
  Vi: VI_GLYPH,
  BSNL: BSNL_GLYPH,
};

/** Inner SVG markup (24×24 viewBox) for an operator's map glyph. */
export function operatorGlyphMarkup(shortName: string): string {
  return GLYPHS[shortName] ?? FALLBACK_GLYPH;
}
