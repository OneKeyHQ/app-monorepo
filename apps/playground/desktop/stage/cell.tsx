// How stories are laid out: parts, cells with one name each, and tables of states.
import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { SizableText } from '@onekeyhq/components/src/primitives/SizeableText';

import { useThemeTurn } from './measure';

// A value of tokens.ts or shadows.ts by its name.
export const ws = (name: string) => `var(--ws-${name})`;

// What is read from something once it is drawn, and again when the theme changes.
export function useRead<T extends HTMLElement>(read: (el: T) => string) {
  const ref = useRef<T>(null);
  const [value, setValue] = useState('');
  const turn = useThemeTurn();
  useLayoutEffect(() => {
    if (ref.current) setValue(read(ref.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn]);
  return { ref, value };
}

export const Note = ({
  children,
  warn,
}: {
  children: ReactNode;
  warn?: boolean;
}) => (
  <SizableText size="$bodySm" color={warn ? '$textCritical' : '$textSubdued'}>
    {children}
  </SizableText>
);

export const Part = ({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) => (
  <section id={id} className="sk-part" aria-label={title}>
    <h2>
      <SizableText size="$headingMd" color="$text">
        {title}
      </SizableText>
    </h2>
    {children}
  </section>
);

export const Line = ({ children }: { children: ReactNode }) => (
  <div className="sk-line">{children}</div>
);

export const Cell = ({
  name,
  wide,
  own,
  line,
  children,
}: {
  name: string;
  // The whole row.
  wide?: boolean;
  // Holds our own components, which do not want what shadcn's count on (build.mjs).
  own?: boolean;
  // One beside the other, each as wide as it is.
  line?: boolean;
  children: ReactNode;
}) => (
  <div className="sk-cell" data-wide={wide ? '' : undefined}>
    <Note>{name}</Note>
    <div className="sk-in" data-ws-reset={own ? undefined : ''}>
      {line ? <Line>{children}</Line> : children}
    </div>
  </div>
);

export type IHeld = { 'data-is'?: string; disabled?: boolean };
export const STATES: Array<{ name: string; held: IHeld }> = [
  { name: 'Rest', held: {} },
  { name: 'Hover', held: { 'data-is': 'hover' } },
  { name: 'Pressed', held: { 'data-is': 'hover active' } },
  { name: 'Focus', held: { 'data-is': 'focus' } },
  { name: 'Disabled', held: { disabled: true } },
];

// Each kind across every state.
export function States({
  rows,
  without = [],
}: {
  rows: Array<{ name: string; draw: (held: IHeld) => ReactNode }>;
  without?: string[];
}) {
  const states = STATES.filter(({ name }) => !without.includes(name));
  return (
    <div
      className="sk-states"
      style={{ gridTemplateColumns: `auto repeat(${states.length}, 1fr)` }}
    >
      <i />
      {states.map(({ name }) => (
        <Note key={name}>{name}</Note>
      ))}
      {rows.map(({ name: row, draw }) => [
        <Note key={row}>{row}</Note>,
        ...states.map(({ name, held }) => (
          <div key={`${row}${name}`}>{draw(held)}</div>
        )),
      ])}
    </div>
  );
}
