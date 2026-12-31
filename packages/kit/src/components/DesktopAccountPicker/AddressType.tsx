// Which kind of address the accounts are listed with, where there is more than one.
/* oxlint-disable onekey/require-testid -- shadcn's Select is a DOM element: its test id is data-testid. */
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@onekeyhq/components/src/desktop/ui/select';
import type { IAccountDeriveTypes } from '@onekeyhq/kit-bg/src/vaults/types';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { useAccountSelectorActions } from '../../states/jotai/contexts/accountSelector/actions';

import { keepKeys, toSearch } from './parts';
import { sayError } from './sayError';
import { AccountPickerTestIDs } from './testIDs';
import { useWords } from './words';

import type { IPlace } from './usePlace';

// Bitcoin and a few others have several addresses per account.
export function useAddressTypes(networkId?: string) {
  const { result } = usePromiseResult(
    async () =>
      networkId
        ? backgroundApiProxy.serviceNetwork.getDeriveInfoItemsOfNetwork({
            networkId,
          })
        : [],
    [networkId],
    { checkIsFocused: false },
  );
  return { items: result ?? [], networkId };
}
export type IAddressTypes = ReturnType<typeof useAddressTypes>;

// A select, with its frame, at the end of what the account is for (Purpose.tsx).
export function AddressType({
  types: { items, networkId },
  place,
}: {
  types: IAddressTypes;
  place: IPlace;
}) {
  const words = useWords();
  const actions = useAccountSelectorActions();
  // As the app's own selector does, it becomes the network's default first. The wallet then goes along; changed for the site
  // alone, the app would take the two for different accounts, put the site back and close the list on the way.
  const pick = async (next: string | null) => {
    const deriveType = next as IAccountDeriveTypes;
    const before = place.deriveType;
    place.chooseType(deriveType);
    try {
      if (networkId) {
        await backgroundApiProxy.serviceNetwork.saveGlobalDeriveTypeForNetwork({
          networkId,
          deriveType,
        });
      }
      await actions.current.updateSelectedAccountDeriveType({
        num: place.num,
        deriveType,
        reason: 'userSelectDeriveType',
      });
    } catch (error) {
      place.chooseType(before);
      sayError(error);
    }
  };
  return (
    <Select
      items={items}
      value={place.deriveType ?? null}
      onValueChange={(next) => void pick(next)}
    >
      <SelectTrigger
        size="sm"
        data-testid={AccountPickerTestIDs.addressType}
        aria-label={words.addressType}
        className="tw:min-w-0 tw:cursor-default tw:font-normal tw:text-foreground"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        data-ws-pick-menu=""
        finalFocus={toSearch}
        onKeyDown={keepKeys}
      >
        <SelectGroup>
          {items.map(({ value, label }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
