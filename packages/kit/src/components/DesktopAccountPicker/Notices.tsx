// What the wallet on show needs, over its accounts, in one line: this computer cannot read it any more, it is not backed up,
// or its device was reset.
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@onekeyhq/components/src/desktop/ui/dropdown-menu';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import accountUtils from '@onekeyhq/shared/src/utils/accountUtils';

import { useWalletLocalSecretEnvelopePreflight } from '../AccountSelector/hooks/useWalletLocalSecretEnvelopePreflight';
import { useWalletLocalSecretEnvelopeIssue } from '../LocalSecretEnvelopeRecovery/walletLocalSecretEnvelopeGuard';
import { useWalletBackupActionList } from '../WalletBackup';

import { keepKeys, toSearch } from './parts';
import { ResetLine } from './ResetLine';
import { AccountPickerTestIDs } from './testIDs';
import { isNotBackedUp } from './walletKind';
import { useWords } from './words';

import type { IGroup } from './types';
import type { IPlace } from './usePlace';

const noop = () => undefined;

function BackUp({ wallet, place }: { wallet: IDBWallet; place: IPlace }) {
  const words = useWords();
  const { items } = useWalletBackupActionList({ wallet });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        data-testid={AccountPickerTestIDs.notice}
        render={<Button variant="outline" size="xs" />}
      >
        {words.backUp}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="tw:w-48"
        data-ws-pick-menu=""
        finalFocus={toSearch}
        onKeyDown={keepKeys}
      >
        {(items ?? []).flatMap((way) =>
          way ? (
            <DropdownMenuItem
              key={String(way.label)}
              onClick={() => place.leave(() => void way.onPress?.(noop))}
            >
              {String(way.label)}
            </DropdownMenuItem>
          ) : (
            []
          ),
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Notices({
  group,
  place,
  goTo,
}: {
  group: IGroup;
  place: IPlace;
  goTo: (walletId: string) => void;
}) {
  const words = useWords();
  const { wallet } = group;
  const { id: walletId } = wallet;
  // Only the wallet on show is asked about: the one in use already was.
  useWalletLocalSecretEnvelopePreflight(
    accountUtils.isHdWallet({ walletId }) ? walletId : undefined,
  );
  const unreadable = useWalletLocalSecretEnvelopeIssue({ walletId });
  const line =
    'tw:flex tw:h-10 tw:shrink-0 tw:items-center tw:justify-between tw:pr-1 tw:pl-3 tw:text-sm';
  // Worse than not being backed up, which it stands in for.
  if (unreadable) {
    // Not "Fix": the app says there what can be done, which is not always something.
    return (
      <div className={line}>
        <span className="tw:text-destructive">{words.walletUnavailable}</span>
        <Button
          variant="outline"
          size="xs"
          data-testid={AccountPickerTestIDs.notice}
          onClick={() => place.fix(unreadable)}
        >
          {words.details}
        </Button>
      </div>
    );
  }
  if (wallet.deprecated) {
    return (
      <ResetLine key={wallet.id} group={group} place={place} goTo={goTo} />
    );
  }
  if (!isNotBackedUp(group)) return null;
  return (
    <div className={line}>
      <span className="ws-pick-caution">{words.notBackedUp}</span>
      {place.editable ? <BackUp wallet={wallet} place={place} /> : null}
    </div>
  );
}
