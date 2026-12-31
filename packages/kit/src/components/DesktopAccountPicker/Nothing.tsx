// With no wallet to choose from. Sites and address fields only list wallets that are backed up, and with none of those it
// says the same.
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@onekeyhq/components/src/desktop/ui/empty';

import { AccountPickerTestIDs } from './testIDs';
import { useWords } from './words';

import type { IPlace } from './usePlace';

export function Nothing({ place }: { place: IPlace }) {
  const words = useWords();
  return (
    <Empty className="tw:w-80">
      <EmptyHeader>
        <EmptyTitle>{words.noWallets}</EmptyTitle>
        <EmptyDescription>{words.noWalletsNote}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button
          size="sm"
          data-testid={AccountPickerTestIDs.addWallet}
          onClick={place.addWallet}
        >
          {words.addWallet}
        </Button>
      </EmptyContent>
    </Empty>
  );
}
