/**
 * Official operator logo assets served from `public/logos`.
 *
 * These are the operators' real brand marks (downloaded from Wikimedia Commons
 * / simple-icons) and are used to identify which operator a tower belongs to
 * on the map and in the sidebar legend.
 */

const LOGOS: Record<string, string> = {
  Jio: 'jio.svg',
  Airtel: 'airtel.svg',
  Vi: 'vi.svg',
  BSNL: 'bsnl.svg',
};

/** Public URL for an operator's original logo, or null when unknown. */
export function operatorLogoUrl(shortName: string): string | null {
  const file = LOGOS[shortName];
  return file ? `${import.meta.env.BASE_URL}logos/${file}` : null;
}
