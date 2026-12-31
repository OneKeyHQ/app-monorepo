// Adding to a column, at the end of its title: a "+" that adds one at once, and for accounts an arrow beside it with what is
// done with many: adding them, and copying all their addresses. On a device each wallet's name has its own, so it is never
// asked which of them is meant.
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Tip } from '@onekeyhq/components/src/desktop/tip';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { Spinner } from '@onekeyhq/components/src/desktop/ui/spinner';

import { askKeyOf } from './Menus';
import { keepKeys } from './parts';
import { AccountPickerTestIDs } from './testIDs';
import { useAdd } from './useAdd';
import { hasMany } from './walletKind';
import { useWords } from './words';

import type { IGroup } from './types';
import type { IPlace } from './usePlace';

export function AddButton({
  testID,
  label,
  busy = false,
  open,
  onAdd,
}: {
  testID: string;
  label: string;
  busy?: boolean;
  // Of the menu it opens, if it does.
  open?: boolean;
  onAdd: (spot: Element) => void;
}) {
  return (
    <Tip label={label} side="top" disabled={open}>
      <Button
        variant="ghost"
        size="icon-xs"
        data-testid={testID}
        aria-label={label}
        aria-haspopup={open === undefined ? undefined : 'menu'}
        aria-expanded={open}
        disabled={busy}
        // It keeps the keyboard meanwhile.
        focusableWhenDisabled
        // Not to be pressed while it works, and that it works is what there is to see.
        className="tw:relative tw:text-muted-foreground tw:data-disabled:opacity-100 tw:before:absolute tw:before:-inset-1 tw:hover:bg-foreground/10 tw:aria-expanded:bg-foreground/10 tw:[&_svg]:size-4!"
        onPointerDown={keepKeys}
        onKeyDown={keepKeys}
        onClick={(event) => {
          event.stopPropagation();
          onAdd(event.currentTarget);
        }}
      >
        {busy ? <Spinner /> : <Glyph name="plus" />}
      </Button>
    </Tip>
  );
}

// At the end of what says whose accounts they are: the column's title, or on a device each wallet's name.
export function AddBeside({ group, place }: { group: IGroup; place: IPlace }) {
  const words = useWords();
  const { add, adding } = useAdd({ group, place });
  if (group.wallet.isMocked || group.failed || !place.editable) return null;
  // One of a device that was reset takes no more, and what it has can still be managed.
  const one = add ? (
    <AddButton
      testID={AccountPickerTestIDs.addAccount}
      label={words.addAccount}
      busy={adding}
      onAdd={() => void add()}
    />
  ) : null;
  if (!hasMany(group)) return one;
  const asked = { group, level: 'accounts' } as const;
  return (
    // One thing to look at, in two parts: the other part shows faintly where one is pointed at.
    <span className="ws-pick-split tw:flex tw:rounded-md">
      {one}
      <Button
        variant="ghost"
        size="icon-xs"
        data-testid={AccountPickerTestIDs.moreForAccounts}
        aria-label={words.moreForAccounts(group.name)}
        aria-haspopup="menu"
        aria-expanded={place.asks === askKeyOf(asked)}
        className="tw:relative tw:w-5 tw:text-muted-foreground tw:before:absolute tw:before:-inset-y-1 tw:before:-right-1 tw:before:left-0 tw:hover:bg-foreground/10 tw:aria-expanded:bg-foreground/10 tw:[&_svg]:size-3.5!"
        onPointerDown={keepKeys}
        onKeyDown={keepKeys}
        onClick={(event) => {
          event.stopPropagation();
          place.ask({ ...asked, spot: event.currentTarget });
        }}
      >
        <Glyph name="chevronDown" />
      </Button>
    </span>
  );
}
