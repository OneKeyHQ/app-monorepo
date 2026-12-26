// One icon of glyphs.ts, at the one icon size, in the text color around it.
import { GLYPHS } from './glyphs';

import type { IGlyph } from './glyphs';

const HTML = Object.fromEntries(
  Object.entries(GLYPHS).map(([name, svg]) => [name, { __html: svg }]),
) as Record<IGlyph, { __html: string }>;

export function Glyph({
  name,
  className,
}: {
  name: IGlyph;
  className?: string;
}) {
  return (
    <svg
      className={className ? `ws-glyph ${className}` : 'ws-glyph'}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      // eslint-disable-next-line react/no-danger
      dangerouslySetInnerHTML={HTML[name]}
    />
  );
}
