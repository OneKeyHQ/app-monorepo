// What the window's frame is made of, with no data in it: what each shows and does comes from where it is used. Whatever
// shadcn has is in ui/ instead.
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentPropsWithRef, ReactNode } from 'react';

import { useIntl } from 'react-intl';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { SizableText } from '../primitives/SizeableText';

import { Glyph } from './Glyph';
import { Tip } from './tip';

import type { IGlyph } from './glyphs';

type IButton = Omit<ComponentPropsWithRef<'button'>, 'children' | 'value'>;

// A page in the sidebar; its icon alone in the footer.
export function Row({
  label,
  glyph,
  active,
  badge,
  iconOnly,
  ...rest
}: IButton & {
  label: string;
  glyph: IGlyph;
  active?: boolean;
  badge?: ReactNode;
  iconOnly?: boolean;
}) {
  const row = (
    <button
      type="button"
      className="ws-row"
      data-active={active ? '' : undefined}
      data-icon-only={iconOnly ? '' : undefined}
      aria-current={active ? 'page' : undefined}
      {...rest}
    >
      <span className="ws-ico">
        <Glyph name={glyph} />
        {badge ? <span className="ws-badge">{badge}</span> : null}
      </span>
      <SizableText
        className="ws-label"
        size="$bodyMd"
        color="inherit"
        numberOfLines={1}
        flex={1}
        userSelect="none"
      >
        {label}
      </SizableText>
    </button>
  );
  // Rows with their label showing need no tooltip.
  return iconOnly ? (
    <Tip label={label} side="top">
      {row}
    </Tip>
  ) : (
    row
  );
}

// An icon button of a bar. A value it stands for goes beside its icon, a number on its corner.
export function Tool({
  glyph,
  label,
  shortcut,
  className,
  value,
  count,
  ...rest
}: IButton & {
  glyph: IGlyph;
  label: string;
  shortcut?: EShortcutEvents | string[];
  value?: ReactNode;
  count?: number;
}) {
  return (
    <Tip label={label} shortcut={shortcut} side="bottom">
      <button
        type="button"
        className={className ? `ws-tool ${className}` : 'ws-tool'}
        aria-label={count ? `${label}, ${count}` : label}
        data-value={value ? '' : undefined}
        {...rest}
      >
        {value}
        <Glyph name={glyph} />
        {count ? <Count value={count} /> : null}
      </button>
    </Tip>
  );
}

// How many, or a dot while no number is known.
export function Count({ value }: { value?: number }) {
  if (value === undefined) return <span className="ws-count" data-dot="" />;
  return <span className="ws-count">{value > 99 ? '99+' : value}</span>;
}

// Out of an opened page, at the left end of its bar.
export function BackTool(props: Pick<IButton, 'onClick'>) {
  const intl = useIntl();
  return (
    <Tool
      glyph="back"
      label={intl.formatMessage({ id: ETranslations.global_back })}
      className="ws-back"
      data-testid="nav-header-back"
      {...props}
    />
  );
}

// Names too long for the row fade out at its edge; ones that fit are untouched.
function useFade(...names: string[]) {
  const ref = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  const key = names.join('\n');
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const check = () => {
      const lines = [...el.querySelectorAll('.ws-who-name')];
      lines.forEach((line) =>
        line.toggleAttribute(
          'data-cut',
          line.scrollWidth > line.clientWidth + 1,
        ),
      );
      setCut(lines.some((line) => line.hasAttribute('data-cut')));
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [key]);
  return { ref, cut };
}

// The wallet's account over its wallet's name, in the sidebar. Both names are written out; resting on the row says them in
// full when one is cut.
export function Who({
  picture,
  name,
  walletName,
  ...rest
}: IButton & { picture: ReactNode; name: string; walletName: string }) {
  const { ref, cut } = useFade(name, walletName);
  return (
    <Tip
      label={[name, walletName].filter(Boolean).join(' · ')}
      side="right"
      disabled={!cut}
    >
      <button
        type="button"
        className="ws-who"
        aria-label={[name, walletName].filter(Boolean).join(', ')}
        {...rest}
      >
        <span className="ws-ico">{picture}</span>
        <span ref={ref} className="ws-who-text">
          <SizableText
            className="ws-who-name"
            size="$bodyMdMedium"
            color="inherit"
            userSelect="none"
          >
            {name}
          </SizableText>
          {walletName ? (
            <SizableText
              className="ws-who-name ws-who-wallet"
              size="$bodySm"
              color="$textSubdued"
              userSelect="none"
            >
              {walletName}
            </SizableText>
          ) : null}
        </span>
        <Glyph name="switch" />
      </button>
    </Tip>
  );
}

const markFit = (list: HTMLElement) =>
  list.toggleAttribute('data-fits', list.scrollHeight <= list.clientHeight);

// Marks a scrolling list while everything in it fits. Its fades follow its scrolling, and once there is nothing left to
// scroll the browser leaves them as they last were, so then they are taken off (frameCss.ts). Its height changes whenever
// it starts or stops fitting.
export function useFit() {
  return useCallback((list: HTMLElement | null) => {
    if (!list) return undefined;
    const observer = new ResizeObserver(() => markFit(list));
    observer.observe(list);
    return () => observer.disconnect();
  }, []);
}
