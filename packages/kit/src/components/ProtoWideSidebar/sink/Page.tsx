// PROTO(wide-sidebar) — every value and every component of the desktop on one page (12-25), to judge them beside each
// other: in the app (index.tsx), with the window and its glass, and on its own in a browser (web/). Everything on it
// is the real component; what looks wrong here is put right there or in tokens.ts, never on this page. A component that is
// added belongs here too: desktop-70/check-tokens.mjs names the ones that are missing.
/* oxlint-disable onekey/require-testid -- a prototype: test ids come with the real code that replaces it. */
import { useEffect, useRef } from 'react';
import type { ComponentProps } from 'react';

import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@onekeyhq/components/src/desktop/ui/toggle-group';

import { Lines } from '../Lines';

import { Containers } from './Containers';
import { Controls } from './Controls';
import { Ours } from './Ours';
import { Together } from './Together';
import { Values } from './Values';

const PARTS = [
  { id: 'sk-values', label: 'Values' },
  { id: 'sk-shadcn', label: 'Controls' },
  { id: 'sk-containers', label: 'Containers' },
  { id: 'sk-ours', label: 'Our own' },
  { id: 'sk-together', label: 'Together' },
];
const THEMES = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
] as const;

const PLACE = '$$components_page_place';

export type ITheme = (typeof THEMES)[number]['id'];

const Theme = ({
  theme,
  onTheme,
}: {
  theme?: ITheme;
  onTheme: (theme: ITheme) => void;
}) => (
  <ToggleGroup
    spacing={1}
    size="sm"
    value={theme ? [theme] : []}
    onValueChange={([next]) => {
      if (next === 'light' || next === 'dark') onTheme(next);
    }}
  >
    {THEMES.map(({ id, label }) => (
      <ToggleGroupItem key={id} value={id}>
        {label}
      </ToggleGroupItem>
    ))}
  </ToggleGroup>
);

export function SinkPage(theme: ComponentProps<typeof Theme>) {
  const scroller = useRef<HTMLDivElement>(null);
  // Where it was before a reload, else its top: the list of a Command brings its chosen row into view once it is drawn, and
  // the page with it.
  useEffect(() => {
    const top = Number(sessionStorage.getItem(PLACE) ?? 0);
    const frame = requestAnimationFrame(() => {
      if (scroller.current) scroller.current.scrollTop = top;
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div className="ws-page" data-page="components" data-line="">
      <header className="ws-bar" data-onekey-overlay-entry="">
        <div className="sk-bar" data-ws-reset="">
          {PARTS.map(({ id, label }) => (
            <Button
              key={id}
              variant="ghost"
              size="sm"
              onClick={() =>
                scroller.current?.querySelector(`#${id}`)?.scrollIntoView()
              }
            >
              {label}
            </Button>
          ))}
        </div>
        <span className="ws-page-gap" />
        <div className="sk-bar" data-ws-reset="">
          <Theme {...theme} />
        </div>
      </header>
      <div
        ref={scroller}
        className="ws-scroll"
        onScrollEnd={({ currentTarget }) =>
          sessionStorage.setItem(PLACE, String(currentTarget.scrollTop))
        }
      >
        <div className="sk-page">
          <Values />
          <Controls />
          <Containers />
          <Ours />
          <Together />
        </div>
      </div>
      <Lines group="page" />
    </div>
  );
}
