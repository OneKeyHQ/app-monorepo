// PROTO(wide-sidebar) — how our own components look, with no data in them (12-25): what they show and do comes from where
// they are used. Whatever shadcn has is in shadcn/ui instead. sink/ shows every one of them in every state.
import { useLayoutEffect, useRef, useState } from 'react';
import type { ComponentPropsWithRef, ReactElement, ReactNode } from 'react';

import { SizableText } from '@onekeyhq/components';
import type { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';

import { NetworkAvatar } from '../NetworkAvatar';

import { Glyph } from './Glyph';
import { Tip } from './tip';
import { useCut } from './useCut';
import { WhoAvatar } from './WhoAvatar';

import type { IGlyph } from './glyphs';
import type { IAccountAvatarProps } from '../AccountAvatar';

type IButton = Omit<ComponentPropsWithRef<'button'>, 'children'>;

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
  // Rows with their label showing need no tooltip. Referral and the device show their name only, no shortcut
  // (decided 12-21).
  return iconOnly ? (
    <Tip label={label} side="top">
      {row}
    </Tip>
  ) : (
    row
  );
}

// An icon button of a bar.
export function Tool({
  glyph,
  label,
  shortcut,
  className,
  ...rest
}: IButton & {
  glyph: IGlyph;
  label: string;
  shortcut?: EShortcutEvents | string[];
}) {
  return (
    <Tip label={label} shortcut={shortcut} side="bottom">
      <button
        type="button"
        className={className ? `ws-tool ${className}` : 'ws-tool'}
        aria-label={label}
        {...rest}
      >
        <Glyph name={glyph} />
      </button>
    </Tip>
  );
}

// On the bell: how many are unread, or a dot while no number is known.
export function Count({ value }: { value?: number }) {
  if (value === undefined) return <span className="ws-count" data-dot="" />;
  return <span className="ws-count">{value > 99 ? '99+' : value}</span>;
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

// The address field: whether the site can be trusted, its domain, then what it sees. A click anywhere else in it edits the
// address.
export function Address({
  host,
  url,
  loading,
  risk,
  onEdit,
  children,
  ...rest
}: Omit<ComponentPropsWithRef<'div'>, 'children'> & {
  host: string;
  url: string;
  loading?: ReactNode;
  risk: ReactNode;
  onEdit?: () => void;
  children?: ReactNode;
}) {
  const { cut, ref } = useCut<HTMLDivElement>('.ws-domain', host);
  return (
    <div
      {...rest}
      ref={ref}
      className="ws-field"
      data-cut={cut ? '' : undefined}
    >
      {loading}
      <Tip label={host} side="bottom" disabled={!cut}>
        <button
          type="button"
          className="ws-url"
          aria-label={url}
          onClick={onEdit}
        />
      </Tip>
      {risk}
      <SizableText
        className="ws-host ws-domain"
        size="$bodyMdMedium"
        color="$text"
        userSelect="none"
        aria-hidden
      >
        <bdi dir="ltr">{host}</bdi>
      </SizableText>
      {children}
    </div>
  );
}

// The row under the tabs when no site is open: the address field asks for one.
export const StartBar = ({
  label,
  onAsk,
  children,
}: {
  label: string;
  onAsk: () => void;
  children?: ReactNode;
}) => (
  <>
    {/* Nothing to go back to or reload yet; they keep their place, so the address does too. */}
    <div className="ws-site-nav st-nav" aria-hidden>
      {(['back', 'forward', 'reload'] as const).map((glyph) => (
        <span key={glyph} className="ws-tool">
          <Glyph name={glyph} />
        </span>
      ))}
    </div>
    <div className="ws-field">
      <button
        type="button"
        className="ws-url"
        aria-label={label}
        onClick={onAsk}
      />
      <span className="st-ask-icon">
        <Glyph name="search" />
      </span>
      <SizableText
        className="ws-host"
        size="$bodyMd"
        color="$textSubdued"
        userSelect="none"
        aria-hidden
      >
        {label}
      </SizableText>
    </div>
    <div className="ws-page-tools">{children}</div>
  </>
);

// Whether the site can be trusted, before its domain; written out when it is flagged.
export function Risk({
  glyph,
  tone,
  word,
  ...rest
}: IButton & {
  glyph: IGlyph;
  tone?: string;
  word?: string;
}) {
  return (
    <button type="button" className="ws-risk" data-tone={tone} {...rest}>
      <Glyph name={glyph} />
      {word ? (
        <SizableText size="$bodyMdMedium" color="inherit" userSelect="none">
          {word}
        </SizableText>
      ) : null}
    </button>
  );
}

// What the site sees, at the end of its address: a small raised button. One that cannot be pressed lies flat.
export const Chip = (props: ComponentPropsWithRef<'button'>) => (
  <button type="button" className="ws-seen" {...props} />
);
const CHIP_PICTURE = '$4.5';

export const ChipNetwork = ({ id, name }: { id: string; name: string }) => (
  <>
    <NetworkAvatar networkId={id} size={CHIP_PICTURE} />
    <SizableText
      className="ws-seen-network"
      size="$bodyMd"
      color="$text"
      numberOfLines={1}
      userSelect="none"
    >
      {name}
    </SizableText>
  </>
);

export const ChipName = ({
  children,
  quiet,
}: {
  children: ReactNode;
  quiet?: boolean;
}) => (
  <SizableText
    className="ws-seen-name"
    size="$bodyMd"
    color={quiet ? '$textSubdued' : '$text'}
    numberOfLines={1}
    userSelect="none"
  >
    {children}
  </SizableText>
);

// The picture and the account's name; its wallet's only where the name alone would be taken for another account's.
export const ChipAccount = ({
  name,
  walletName,
  ...who
}: Pick<IAccountAvatarProps, 'account' | 'indexedAccount'> & {
  name?: string;
  walletName?: string;
}) => (
  <>
    <WhoAvatar size={CHIP_PICTURE} borderRadius="$1" {...who} />
    <ChipName>{name}</ChipName>
    {walletName ? <ChipName quiet>{walletName}</ChipName> : null}
  </>
);

// Several networks at once.
export const ChipStack = ({ ids }: { ids: string[] }): ReactElement => (
  <span className="ws-seen-stack">
    {ids.slice(0, 3).map((id) => (
      <NetworkAvatar key={id} networkId={id} size={CHIP_PICTURE} />
    ))}
  </span>
);
