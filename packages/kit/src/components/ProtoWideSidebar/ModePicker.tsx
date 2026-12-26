// PROTO(wide-sidebar) — the two ways a wallet's account and the sites' can go together (12-24), to switch between at the
// bottom of the window while showing or recording them. Each is one of the app's own three settings. The third, "Align
// dApp account to wallet", is given up: whoever has it is taken to "Sites use their own accounts", where every site stays on
// the account it has. With a site open, also whether it is connected with one account or with several.
import { useEffect } from 'react';

import { useSettingsPersistAtom } from '@onekeyhq/kit-bg/src/states/jotai/atoms/settings';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import { EAlignPrimaryAccountMode } from '@onekeyhq/shared/types/dappConnection';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import { useWalletAccount } from '../../views/Discovery/desktop/relation';
import { useOpenSite } from '../../views/Discovery/desktop/useOpenSite';
import { useSiteAccounts } from '../../views/Discovery/desktop/useSiteAccounts';
import { withBrowserProvider } from '../../views/Discovery/pages/Browser/WithBrowserProvider';
import { AccountSelectorProviderMirror } from '../AccountSelector';

import { connectScene } from './sceneConnect';
import { useProto } from './store';

const { AlwaysUsePrimaryAccount, Independent } = EAlignPrimaryAccountMode;
const MODES = [
  { id: AlwaysUsePrimaryAccount, label: 'Sites follow wallet' },
  { id: Independent, label: 'Sites use their own accounts' },
];

const set = (id: EAlignPrimaryAccountMode) =>
  void backgroundApiProxy.serviceSetting.setAlignPrimaryAccountMode(id);

const HOME = { sceneName: EAccountSelectorSceneName.home, sceneUrl: '' };
const NUM = [0];
const SCENES = [
  { several: false, label: 'One account' },
  { several: true, label: 'Several accounts' },
];

function Scenes({ origin }: { origin: string }) {
  const { accounts } = useSiteAccounts(origin);
  const { selectedAccount } = useWalletAccount();
  const { walletId } = selectedAccount;
  const count = accounts?.length ?? 0;
  return SCENES.map(({ several, label }) => (
    <button
      key={label}
      type="button"
      aria-pressed={several ? count > 1 : count === 1}
      onClick={() => {
        if (walletId) void connectScene(origin, walletId, several);
      }}
    >
      {label}
    </button>
  ));
}

function ModePickerView({ route }: { route?: { name: string } }) {
  const origin = useOpenSite(route?.name)?.origin;
  const [{ alignPrimaryAccountMode: now }] = useSettingsPersistAtom();
  const { sink } = useProto();
  const isKnown = MODES.some(({ id }) => id === now);
  useEffect(() => {
    if (!isKnown) set(Independent);
  }, [isKnown]);
  if (sink) return null;
  return (
    <div
      className="ws-lines-panel ws-modes"
      role="group"
      aria-label="Wallet and site accounts"
      data-testid="ws-modes"
    >
      {MODES.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === now}
          onClick={() => set(id)}
        >
          {label}
        </button>
      ))}
      {origin ? (
        <AccountSelectorProviderMirror config={HOME} enabledNum={NUM}>
          <i />
          <Scenes origin={origin} />
        </AccountSelectorProviderMirror>
      ) : null}
    </div>
  );
}

export const ModePicker = withBrowserProvider(ModePickerView);
