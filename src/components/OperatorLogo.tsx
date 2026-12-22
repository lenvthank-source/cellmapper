import { operatorLogoUrl } from '../data/operatorLogos';
import { OperatorGlyph } from './OperatorGlyph';

interface OperatorLogoProps {
  shortName: string;
  size?: number;
  className?: string;
}

/** Renders an operator's original logo, falling back to the abstract glyph. */
export function OperatorLogo({ shortName, size = 16, className }: OperatorLogoProps) {
  const url = operatorLogoUrl(shortName);
  if (!url) return <OperatorGlyph shortName={shortName} size={size} className={className} />;
  return (
    <img
      src={url}
      alt={`${shortName} logo`}
      width={size}
      height={size}
      className={`object-contain ${className ?? ''}`}
      loading="lazy"
    />
  );
}
