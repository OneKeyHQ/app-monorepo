// Every value of tokens.ts, shadows.ts and glyphs.ts, taken from there, so a new one shows up by
// itself.
import { useRef } from 'react';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { GLYPHS } from '@onekeyhq/components/src/desktop/glyphs';
import type { IGlyph } from '@onekeyhq/components/src/desktop/glyphs';
import { SHADOWS } from '@onekeyhq/components/src/desktop/shadows';
import {
  EASE,
  FILL,
  MS,
  RADIUS,
  SHADCN_COLOR,
  SHADCN_RADIUS,
  SPACE,
  TEXT,
} from '@onekeyhq/components/src/desktop/tokens';
import { SizableText } from '@onekeyhq/components/src/primitives/SizeableText';

import { Note, useRead, ws } from './stage/cell';
import { contrastOf, fontOf, hexOf } from './stage/measure';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

// The app's own names for text and icons, those the desktop uses.
const INKS = [
  { name: 'text', says: 'Account #1' },
  { name: 'textSubdued', says: 'Wallet 1' },
  { name: 'textDisabled', says: 'No activity yet' },
  { name: 'textSuccess', says: '+2.41%' },
  { name: 'textCritical', says: '-1.08%' },
  { name: 'textCaution', says: 'Suspicious site' },
];
const GROUNDS = ['page', 'field', 'selected', 'raised'];
const ENOUGH = 4.5;

function Ink({ name, says }: { name: string; says: string }) {
  const { ref, value } = useRead<HTMLSpanElement>((el) =>
    contrastOf(el).toFixed(1),
  );
  return (
    <>
      <span ref={ref} style={{ color: `var(--${name})` }}>
        <SizableText size="$bodyMd" color="inherit" numberOfLines={1}>
          {says}
        </SizableText>
      </span>
      <Note warn={Number(value) < ENOUGH}>{value}</Note>
    </>
  );
}

const OnFills = () => (
  <div
    className="sk-colors"
    style={{ gridTemplateColumns: `repeat(${GROUNDS.length + 1}, 1fr)` }}
  >
    <div />
    {GROUNDS.map((ground) => (
      <div key={ground}>
        <Note>{ground}</Note>
      </div>
    ))}
    {INKS.map(({ name, says }) => [
      <div key={name}>
        <Note>{name}</Note>
      </div>,
      ...GROUNDS.map((ground) => (
        <div key={ground} style={{ background: ws(ground) }}>
          <Ink name={name} says={says} />
        </div>
      )),
    ])}
  </div>
);

function Fill({ name, value }: { name: string; value: string }) {
  const { ref, value: hex } = useRead<HTMLDivElement>((el) => {
    // Two layers in light: the picture is what shows, and it has no one color to read.
    const { backgroundImage } = getComputedStyle(el);
    return backgroundImage === 'none' ? hexOf(el) : 'two layers';
  });
  return (
    <div>
      <div
        ref={ref}
        className="sk-box"
        style={{
          background: value,
          borderRadius: ws('radius-lg'),
          boxShadow: ws('ring'),
        }}
      />
      <Note>{name}</Note>
      <Note>{hex}</Note>
    </div>
  );
}

const SAYS: Record<keyof typeof TEXT, string> = {
  $bodySm: 'Wallet 1',
  $bodyMd: 'Search dApps or enter URL',
  $bodyMdMedium: 'Account #1',
  $bodyLgMedium: 'Connect hardware wallet',
  $headingMd: 'Notifications',
};
const LONG =
  'lido.fi will use the account you choose. Account #5 has no Ethereum address, so the site stays on the account it is connected with.';

function Style({ size }: { size: keyof typeof TEXT }) {
  const { ref, value } = useRead<HTMLDivElement>((el) => {
    const text = el.firstElementChild;
    return text ? fontOf(text) : '';
  });
  return (
    <div ref={ref} className="sk-type">
      <SizableText size={size} color="$text">
        {SAYS[size]} 1,642.18
      </SizableText>
      <Note>
        {size.slice(1)} · {value}
      </Note>
    </div>
  );
}
const STYLES = Object.keys(TEXT) as Array<keyof typeof TEXT>;

function ShadcnText({ name, className }: { name: string; className: string }) {
  const { ref, value } = useRead<HTMLParagraphElement>(fontOf);
  return (
    <div className="sk-type">
      <p ref={ref} className={className}>
        Search dApps or enter URL 1,642.18
      </p>
      <Note>
        {name} · {value}
      </Note>
    </div>
  );
}

// What moves takes a curve of ours; a fade is the plain ease-out.
type IMs = keyof typeof MS;
const MOVES: Partial<Record<IMs, keyof typeof EASE | 'fade'>> = {
  fade: 'fade',
  slide: 'out',
  'slide-far': 'out',
  'sidebar-show': 'move',
  'sidebar-hide': 'move',
  'tools-hide': 'fade',
  'float-show': 'out',
  'float-hide': 'fade',
  load: 'out',
  'load-hide': 'fade',
};

function Move({ name }: { name: IMs }) {
  const dot = useRef<HTMLSpanElement>(null);
  const curve = MOVES[name];
  const play = () => {
    const el = dot.current;
    if (!el || !curve) return;
    if (curve === 'fade') {
      const away = /hide/.test(name);
      el.animate([{ opacity: away ? 1 : 0 }, { opacity: away ? 0 : 1 }], {
        duration: MS[name],
        easing: 'ease-out',
      });
      return;
    }
    const room = (el.parentElement?.clientWidth ?? 0) - el.offsetWidth - 24;
    el.animate(
      [{ transform: 'none' }, { transform: `translateX(${room}px)` }],
      { duration: MS[name], easing: EASE[curve] },
    );
  };
  return (
    <div>
      <button
        type="button"
        className="sk-track"
        aria-label={`Play ${name}`}
        onClick={play}
      >
        <span ref={dot} className="sk-play" />
      </button>
      <Note>{name}</Note>
      <Note>
        {MS[name]} ms{curve ? ` · ${curve}` : ' · wait'}
      </Note>
    </div>
  );
}

const meta = { title: 'Values', tags: ['!manifest'] } satisfies Meta;
export default meta;

export const TextOnFills: StoryObj = {
  name: 'Text on each fill, and its contrast',
  parameters: { wide: true, own: true },
  render: () => (
    <>
      {' '}
      <OnFills />
    </>
  ),
};

export const Fills: StoryObj = {
  name: 'Fills',
  parameters: { wide: true, own: true },
  render: () => (
    <>
      {' '}
      <div className="sk-fills">
        {Object.keys(FILL).map((name) => (
          <Fill key={name} name={name} value={ws(name)} />
        ))}
      </div>
    </>
  ),
};

export const ShadcnColors: StoryObj = {
  name: "shadcn's names for the app's colors",
  parameters: { wide: true, own: true },
  render: () => (
    <>
      {' '}
      <div className="sk-fills">
        {Object.entries(SHADCN_COLOR).map(([name, value]) => (
          <Fill key={name} name={name} value={value} />
        ))}
      </div>
    </>
  ),
};

export const Text: StoryObj = {
  name: 'Text',
  parameters: { own: true },
  render: () => (
    <>
      {' '}
      {STYLES.map((size) => (
        <Style key={size} size={size} />
      ))}
      <SizableText size="$bodyMd" color="$text">
        {LONG}
      </SizableText>
    </>
  ),
};

export const ShadcnTexts: StoryObj = {
  name: "Text inside shadcn's components",
  render: () => (
    <>
      {' '}
      <ShadcnText name="text-xs" className="tw:text-xs" />
      <ShadcnText name="text-[0.8rem]" className="tw:text-[0.8rem]" />
      <ShadcnText name="text-sm" className="tw:text-sm" />
      <ShadcnText name="text-base" className="tw:text-base" />
      <p className="tw:text-sm">{LONG}</p>
    </>
  ),
};

export const Corners: StoryObj = {
  name: 'Corners',
  parameters: { wide: true, own: true },
  render: () => (
    <>
      {' '}
      <div className="sk-fills">
        {Object.entries(RADIUS).map(([name, px]) => (
          <div key={name}>
            <div
              className="sk-box"
              style={{
                background: ws('field'),
                borderRadius: ws(`radius-${name}`),
                boxShadow: ws('ring'),
              }}
            />
            <Note>
              {name} · {px}
            </Note>
          </div>
        ))}
      </div>
      <div className="sk-fills">
        {Object.entries(SHADCN_RADIUS).map(([name, px]) => (
          <div key={name}>
            <div
              className="sk-box"
              style={{
                background: ws('field'),
                borderRadius: px,
                boxShadow: ws('ring'),
              }}
            />
            <Note>
              shadcn {name} · {px}
            </Note>
          </div>
        ))}
      </div>
    </>
  ),
};

export const Shadows: StoryObj = {
  name: 'Shadows, each with the ring',
  parameters: { wide: true, own: true },
  render: () => (
    <>
      {' '}
      <div className="sk-fills">
        {['ring', ...Object.keys(SHADOWS)].map((name) => (
          <div key={name}>
            <div
              className="sk-box"
              style={{
                background: ws('raised'),
                borderRadius: ws('radius-lg'),
                boxShadow:
                  name === 'ring'
                    ? ws('ring')
                    : `${ws('ring')}, ${ws(`shadow-${name}`)}`,
              }}
            />
            <Note>{name}</Note>
          </div>
        ))}
      </div>
    </>
  ),
};

export const Space: StoryObj = {
  name: 'Space',
  parameters: { wide: true, own: true },
  render: () => (
    <>
      {' '}
      <div className="sk-line">
        {SPACE.map((px) => (
          <div key={px} className="sk-type">
            <div style={{ width: px, height: 24, background: ws('line') }} />
            <Note>{px}</Note>
          </div>
        ))}
      </div>
    </>
  ),
};

export const Motion: StoryObj = {
  name: 'Motion, press to play',
  parameters: { wide: true, own: true },
  render: () => (
    <>
      {' '}
      <div className="sk-fills">
        {(Object.keys(MS) as IMs[]).map((name) => (
          <Move key={name} name={name} />
        ))}
      </div>
    </>
  ),
};

export const Icons: StoryObj = {
  name: 'Icons, at the size of the sidebar and the bars',
  parameters: { wide: true, own: true },
  render: () => (
    <>
      {' '}
      <div className="sk-icons">
        {(Object.keys(GLYPHS) as IGlyph[]).map((name) => (
          <div key={name}>
            <Glyph name={name} />
            <Note>{name}</Note>
          </div>
        ))}
      </div>
    </>
  ),
};
