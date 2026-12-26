// The light of a site loading, as far along as it is told (useSiteLoad.ts).
import type { CSSProperties } from 'react';

export type ILoad = { run: number; at: number; done?: boolean };

export function SiteLight({ load }: { load?: ILoad }) {
  if (!load) return null;
  return (
    <div
      key={load.run}
      className="ws-loading"
      data-done={load.done ? '' : undefined}
      aria-hidden
    >
      <i style={{ '--at': load.at } as CSSProperties} />
    </div>
  );
}
