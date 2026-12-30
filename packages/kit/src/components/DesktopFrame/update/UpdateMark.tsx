// The small sign of each state, at the sidebar's icon size.
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import type { IGlyph } from '@onekeyhq/components/src/desktop/glyphs';
import { Spinner } from '@onekeyhq/components/src/desktop/ui/spinner';

import type { IPhase } from './updateState';

const ROUND = 2 * Math.PI * 9.25;

function Ring({ percent }: { percent: number }) {
  const shown = Math.max(0, Math.min(percent, 100));
  return (
    <svg className="ws-glyph ws-up-ring" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9.25" />
      {/* At nothing its round ends would still show as a dot. */}
      {shown < 1 ? null : (
        <circle
          cx="12"
          cy="12"
          r="9.25"
          strokeDasharray={ROUND}
          strokeDashoffset={ROUND * (1 - shown / 100)}
        />
      )}
    </svg>
  );
}

export function Turning() {
  return (
    <Spinner className="ws-up-spin" role="presentation" aria-hidden="true" />
  );
}

const GLYPH: Partial<Record<IPhase, [IGlyph, string]>> = {
  available: ['update', 'ws-up-good'],
  ready: ['restart', 'ws-up-good'],
  // The tick is drawn, for the one moment it is about.
  updated: ['done', 'ws-up-good ws-up-drawn'],
  failed: ['alert', 'ws-up-bad'],
  unsafe: ['shieldFailed', 'ws-up-bad'],
};

export function UpdateMark({
  phase,
  percent,
  isStore,
  isStarting,
}: {
  phase: IPhase;
  percent: number;
  isStore: boolean;
  isStarting: boolean;
}) {
  if (phase === 'download') return <Ring percent={percent} />;
  const [glyph, className] = GLYPH[phase] ?? [];
  if (!glyph || isStarting) return <Turning />;
  return <Glyph name={isStore ? 'store' : glyph} className={className} />;
}
