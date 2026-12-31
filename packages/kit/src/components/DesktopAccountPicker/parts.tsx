// What the rows of both columns are made of.
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { useCallback, useRef, useState } from 'react';
import type { ReactElement, ReactNode, Ref } from 'react';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Tip } from '@onekeyhq/components/src/desktop/tip';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { WalletAvatar } from '../WalletAvatar';

import { AccountPickerTestIDs } from './testIDs';
import { isDragging } from './useReorder';
import { isHiddenWallet } from './walletKind';
import { useWords } from './words';

import type { IBit } from './search';
import type { IGroup } from './types';

// The first column of every row, so what they say starts on one line.
export function Lead({ children }: { children?: ReactNode }) {
  return (
    <span
      className="tw:flex tw:size-6 tw:shrink-0 tw:items-center tw:justify-center"
      aria-hidden
    >
      {children}
    </span>
  );
}

export function More({
  name,
  open,
  className = '',
  onAsk,
}: {
  name: string;
  open: boolean;
  className?: string;
  onAsk: (spot: Element) => void;
}) {
  const words = useWords();
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      data-testid={AccountPickerTestIDs.more(name)}
      aria-label={words.moreFor(name)}
      aria-haspopup="menu"
      aria-expanded={open}
      // Pressed beside it, the row is picked and the list gone: it is pressed as far as the row's edge.
      className={`tw:before:absolute tw:before:-inset-1.25 tw:text-muted-foreground tw:hover:bg-foreground/10 tw:aria-expanded:bg-foreground/10 tw:[&_svg]:size-4! ${className}`}
      onClick={(event) => {
        event.stopPropagation();
        onAsk(event.currentTarget);
      }}
    >
      <Glyph name="more" />
    </Button>
  );
}

// A hidden wallet has no picture of its own, only that it is one. In a menu, and in a row, as large as an account's.
const SIZES = {
  small: { token: '$4', device: '$4', lock: 'tw:size-3.5', box: '' },
  // A device is drawn narrow in its square, so it is given a larger one to look as big as the others.
  row: {
    token: '$6',
    device: '$7',
    lock: 'tw:size-4.5',
    box: 'tw:size-6',
  },
} as const;
export function WalletIcon({
  wallet,
  size = 'row',
}: Pick<IGroup, 'wallet'> & { size?: keyof typeof SIZES }) {
  const { token, device, lock, box } = SIZES[size];
  const isDevice = accountUtils.isHwOrQrWallet({ walletId: wallet.id });
  return isHiddenWallet({ wallet }) ? (
    <span className="tw:flex tw:items-center tw:justify-center tw:text-muted-foreground">
      <Glyph name="lock" className={lock} />
    </span>
  ) : (
    <span className={`tw:flex tw:items-center tw:justify-center ${box}`}>
      <WalletAvatar size={isDevice ? device : token} wallet={wallet} />
    </span>
  );
}

// What was typed stands out by the rest stepping back: the weight stays, so nothing moves.
export function Hits({ bits }: { bits: IBit[] }) {
  return bits.map(({ text, hit }, index) => (
    <span
      // eslint-disable-next-line react/no-array-index-key
      key={index}
      className={hit ? 'tw:text-foreground' : 'tw:text-muted-foreground'}
    >
      {text}
    </span>
  ));
}

// A row whose name may have no room, given all else it says: the full one is then said beside the list. It is measured as
// the pointer gets there, since that is also when the row may show more than it did.
export function RowTip({
  label,
  always = false,
  disabled,
  children,
}: {
  label: string;
  // It says more than the row does.
  always?: boolean;
  disabled: boolean;
  children: (row: {
    ref: Ref<HTMLDivElement>;
    onPointerEnter: () => void;
  }) => ReactElement;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  const measure = useCallback(() => {
    const names = ref.current?.querySelectorAll('[data-name]') ?? [];
    setCut(
      !isDragging() &&
        [...names].some((name) => name.scrollWidth > name.clientWidth),
    );
  }, []);
  return (
    <Tip label={label} side="right" disabled={disabled || !(always || cut)}>
      {children({ ref, onPointerEnter: measure })}
    </Tip>
  );
}

const SEARCH = '.ws-pick input[role="combobox"]';
// A menu that opens from a button in the list gives the keyboard back to the search, so typing goes on there.
export const toSearch = () =>
  document.querySelector<HTMLElement>(SEARCH) ?? true;
export const keepKeys = (event: { stopPropagation: () => void }) =>
  event.stopPropagation();
