import { operatorGlyphMarkup } from '../data/operatorGlyphs';

interface OperatorGlyphProps {
  shortName: string;
  size?: number;
  /** Renders the glyph in this colour; defaults to the current text colour. */
  color?: string;
  className?: string;
  strokeWidth?: number;
}

/**
 * Renders an operator's custom map glyph. The markup is a static, trusted
 * string defined in code, so dangerouslySetInnerHTML is safe here.
 */
export function OperatorGlyph({
  shortName,
  size = 16,
  color,
  className,
  strokeWidth = 1.8,
}: OperatorGlyphProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={color ? { color } : undefined}
      className={className}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: operatorGlyphMarkup(shortName) }}
    />
  );
}
