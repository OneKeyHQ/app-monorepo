// How the parts of the browser's address look, with no data in them: what they show and do comes from where they are used.
import type { ComponentPropsWithRef, ReactElement, ReactNode } from 'react';

import { SizableText } from '@onekeyhq/components';
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import type { IGlyph } from '@onekeyhq/components/src/desktop/glyphs';
import { Tip } from '@onekeyhq/components/src/desktop/tip';
import { useCut } from '@onekeyhq/components/src/desktop/useCut';

import { WhoAvatar } from '../../../components/DesktopFrame/WhoAvatar';
import { NetworkAvatar } from '../../../components/NetworkAvatar';

import { DesktopBrowserTestIDs } from './testIDs';

import type { IAccountAvatarProps } from '../../../components/AccountAvatar';

type IButton = Omit<ComponentPropsWithRef<'button'>, 'children'>;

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
          data-testid={DesktopBrowserTestIDs.address}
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
        data-testid={DesktopBrowserTestIDs.address}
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
