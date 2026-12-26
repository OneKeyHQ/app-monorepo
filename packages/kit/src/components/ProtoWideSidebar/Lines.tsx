// PROTO(wide-sidebar) — the lines the window is built on, drawn over it to check against (12-23), and the panel at the
// bottom right that shows them. They are where things should be, not measured from where they are, so what is off its
// line shows. Each group sits inside the part it belongs to and moves with it. Solid is an edge, dashed the middle of
// what sits on it; the number is the distance from the nearer edge of that part.
import { BROWSER_BAR, HEAD } from './head';
import { store, useProto } from './store';

import type { ILineGroup } from './store';

type ILine = {
  // Across the part (y) or down it (x), and from which side.
  from: 'top' | 'bottom' | 'left' | 'right';
  at: number;
  mid?: boolean;
  // Only where the page has it: its content, the buttons on the left, the panel, the browser's second row.
  only?: 'content' | 'nav' | 'panel' | 'browser';
};
const GROUPS: Array<{ id: ILineGroup; label: string }> = [
  { id: 'header', label: 'Header' },
  { id: 'sidebar', label: 'Sidebar' },
  { id: 'page', label: 'Page' },
];
const LINES: Record<ILineGroup, ILine[]> = {
  header: [
    { from: 'top', at: HEAD / 2, mid: true },
    { from: 'top', at: HEAD },
  ],
  sidebar: [
    // The account's row, on the browser's second.
    { from: 'top', at: HEAD * 1.5, mid: true },
    { from: 'top', at: HEAD * 2 },
    { from: 'left', at: 10 },
    { from: 'left', at: 28, mid: true },
    { from: 'left', at: 46 },
    { from: 'right', at: 24, mid: true },
    { from: 'right', at: 10 },
    { from: 'right', at: 0 },
    // The footer: the header upside down.
    { from: 'bottom', at: HEAD / 2, mid: true },
    { from: 'bottom', at: HEAD },
  ],
  page: [
    { from: 'left', at: 27, mid: true, only: 'nav' },
    { from: 'right', at: 30, mid: true },
    { from: 'right', at: 360, only: 'panel' },
    { from: 'top', at: HEAD * 1.5, mid: true, only: 'browser' },
    { from: 'top', at: BROWSER_BAR, only: 'browser' },
  ],
};

export function Lines({ group }: { group: ILineGroup }) {
  const { lines, lineGroups, width } = useProto();
  if (!lines || !lineGroups.includes(group)) return null;
  return (
    <div className="ws-lines" data-group={group} aria-hidden>
      {LINES[group].map(({ from, at, mid, only }) => (
        <i
          key={`${from}${at}`}
          data-from={from}
          data-mid={mid ? '' : undefined}
          data-only={only}
          style={{ [from]: at }}
        >
          <b>{at || width}</b>
        </i>
      ))}
      {group === 'page' ? (
        <>
          <i data-from="left" data-only="content" data-content="left" />
          <i data-from="right" data-only="content" data-content="right" />
        </>
      ) : null}
    </div>
  );
}

export function LinesPanel() {
  const { lines, lineGroups, sink } = useProto();
  const toggle = (id: ILineGroup) =>
    store.set({
      lineGroups: lineGroups.includes(id)
        ? lineGroups.filter((group) => group !== id)
        : [...lineGroups, id],
    });
  return (
    <div className="ws-lines-panel" data-testid="ws-lines-panel">
      <button
        type="button"
        aria-pressed={sink}
        onClick={() => store.set({ sink: !sink })}
      >
        Components
      </button>
      {lines
        ? GROUPS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={lineGroups.includes(id)}
              onClick={() => toggle(id)}
            >
              {label}
            </button>
          ))
        : null}
      <button
        type="button"
        role="switch"
        aria-checked={lines}
        onClick={() => store.set({ lines: !lines })}
      >
        Structure
        <span />
      </button>
    </div>
  );
}
