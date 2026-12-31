// The device of the wallet on show was reset: said in one line, as the other things that can be the matter with a wallet
// (Notices.tsx), and the rest is a press away. What it does is the app's own (DeprecatedWalletBanner.tsx).
/* oxlint-disable onekey/require-testid -- shadcn's Button is a DOM element: its test id is data-testid. */
import { useEffect, useMemo } from 'react';

import { useIntl } from 'react-intl';

import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@onekeyhq/components/src/desktop/ui/dropdown-menu';
import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { usePromiseResult } from '../../hooks/usePromiseResult';
import { useAccountSelectorContextData } from '../../states/jotai/contexts/accountSelector';
import { resolveUsableWalletWithDevice } from '../../states/jotai/contexts/deviceDetails/deviceStateManagement';
import {
  getTitleAndDescription,
  showWalletRemoveDialog,
} from '../../views/AccountManagerStacks/components/WalletEdit/WalletRemoveDialog';
import { useNavigateToPickYourDevicePage } from '../../views/Onboarding/hooks/useToOnBoardingPage';

import { keepKeys, toSearch } from './parts';
import { AccountPickerTestIDs } from './testIDs';
import { useWords } from './words';

import type { IGroup } from './types';
import type { IPlace } from './usePlace';

type IResetProps = {
  group: IGroup;
  place: IPlace;
  // Puts another wallet on show.
  goTo: (walletId: string) => void;
};

function useReset({ group, place, goTo }: IResetProps) {
  const { wallet, device } = group;
  const { editable, leave } = place;
  const intl = useIntl();
  const { config } = useAccountSelectorContextData();
  const toPickYourDevicePage = useNavigateToPickYourDevicePage();
  const known = useMemo(
    () => ({ wallet, device }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [wallet.id, device?.id],
  );
  // Added again, the device is another one with a wallet of its own: that is where to go.
  const { result: next, run } = usePromiseResult<IDBWallet | null>(
    async () => {
      try {
        const all =
          await backgroundApiProxy.serviceAccount.getAllHwQrWalletWithDevice({
            filterHiddenWallet: true,
            filterQrWallet: true,
          });
        const usable = resolveUsableWalletWithDevice(known, Object.values(all));
        return usable && usable.wallet.id !== known.wallet.id
          ? usable.wallet
          : null;
      } catch {
        return null;
      }
    },
    [known],
    { checkIsFocused: false },
  );
  useEffect(() => {
    const again = () => void run();
    appEventBus.on(EAppEventBusNames.WalletUpdate, again);
    return () => {
      appEventBus.off(EAppEventBusNames.WalletUpdate, again);
    };
  }, [run]);
  if (next === undefined) return undefined;
  const t = (id: ETranslations) =>
    intl.formatMessage({ id }, { name: next?.name });
  const remove = editable
    ? {
        label: t(ETranslations.global_remove),
        run: () =>
          leave(() => {
            const { title, description, isHwOrQr } = getTitleAndDescription({
              wallet,
              intl,
            });
            showWalletRemoveDialog({
              config,
              title,
              description,
              showCheckBox: !isHwOrQr,
              defaultChecked: false,
              wallet,
            });
          }),
      }
    : undefined;
  if (next) {
    return {
      title: t(ETranslations.wallet_device_reset_replaced__title),
      says: t(ETranslations.wallet_device_reset_replaced__desc),
      act: {
        label: t(ETranslations.wallet_device_reset_switch__action),
        run: () => goTo(next.id),
      },
      remove,
    };
  }
  return {
    title: t(ETranslations.wallet_device_reset__title),
    says: t(ETranslations.wallet_device_reset__desc),
    // Only to choose from, there is nothing to do about it here.
    act: editable
      ? {
          label: t(ETranslations.wallet_device_reset_add_device__action),
          run: () => leave(() => void toPickYourDevicePage()),
        }
      : undefined,
    remove,
  };
}

export function ResetLine(props: IResetProps) {
  const words = useWords();
  const reset = useReset(props);
  if (!reset) return null;
  const { title, says, act, remove } = reset;
  return (
    <div className="tw:flex tw:h-10 tw:shrink-0 tw:items-center tw:justify-between tw:gap-3 tw:pr-1 tw:pl-3 tw:text-sm">
      <span className="ws-pick-caution tw:min-w-0 tw:truncate">{title}</span>
      <DropdownMenu>
        <DropdownMenuTrigger
          data-testid={AccountPickerTestIDs.notice}
          render={<Button variant="outline" size="xs" />}
        >
          {act ? words.fix : words.details}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="tw:w-64"
          data-ws-pick-menu=""
          finalFocus={toSearch}
          onKeyDown={keepKeys}
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel className="tw:font-normal">
              {says}
            </DropdownMenuLabel>
            {[act, remove].map((it) =>
              it ? (
                <DropdownMenuItem
                  key={it.label}
                  variant={it === remove ? 'destructive' : 'default'}
                  onClick={it.run}
                >
                  {it.label}
                </DropdownMenuItem>
              ) : null,
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
