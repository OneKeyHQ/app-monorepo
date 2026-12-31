/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';

import { Toast } from '@onekeyhq/components';
import { getBotWalletDisabledMessage } from '@onekeyhq/kit/src/utils/botWalletDisabledToast';
import { appLocale } from '@onekeyhq/shared/src/locale/appLocale';
import { EKeylessSunsetPhase } from '@onekeyhq/shared/types/setting';

import SwapToAnotherAddressModal from '../../../Swap/pages/modal/SwapToAnotherAddressModal';

import { SendDataInputContainer } from './SendDataInputContainer';

const mockAddress = { raw: 'recipient', resolved: 'recipient' };
const mockLookup = jest.fn<Promise<{ accountId: string }[]>, [unknown]>();
const mockContinue = jest.fn();
let mockPhase = EKeylessSunsetPhase.RecoveryOnly;
const mockContainer = ({ children }: { children: ReactNode }) => children;

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@react-navigation/core', () => ({
  useRoute: () => ({ params: { networkId: 'evm--1', accountId: 'hd-1--evm' } }),
}));
jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children: ReactNode }) => children;
  const Confirm = ({
    onConfirm,
    children,
  }: {
    onConfirm?: () => void;
    children?: ReactNode;
  }) => (onConfirm ? <button onClick={onConfirm}>Confirm</button> : children);
  return {
    Page: Object.assign(Container, {
      Body: () => null,
      Header: () => null,
      Footer: Confirm,
      FooterActions: Confirm,
    }),
    Form: Container,
    Toast: { error: jest.fn() },
    useMedia: () => ({}),
    useForm: () => ({
      watch: (name: string) =>
        name === 'to' || name === 'address' ? mockAddress : '',
      formState: { errors: {}, isValid: true },
      trigger: mockContinue,
      handleSubmit: (submit: (data: unknown) => void) => () =>
        submit({ address: mockAddress }),
    }),
  };
});
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: {
    serviceAccount: {
      getAccountNameFromAddress: (params: unknown) => mockLookup(params),
      isBotWalletDeactivated: async () => true,
    },
    serviceSetting: {
      getEffectiveKeylessSunsetConfig: async () => ({ phase: mockPhase }),
    },
  },
}));
jest.mock('@onekeyhq/kit/src/components/AccountSelector', () => ({
  AccountSelectorProviderMirror: (props: { children: ReactNode }) =>
    mockContainer(props),
}));
jest.mock('@onekeyhq/kit/src/components/AddressInput', () => ({
  AddressInputField: () => null,
}));
jest.mock(
  '@onekeyhq/kit/src/components/AddressInput/AddressSecurityHeaderRightButton',
  () => ({}),
);
jest.mock(
  '@onekeyhq/kit/src/components/AddressInput/confirmCexDepositIfUnsupported',
  () => ({}),
);
jest.mock('@onekeyhq/kit/src/components/ListItem', () => ({}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({}));
jest.mock('@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAccountData', () => ({
  useAccountData: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => () => ({
  pop: mockContinue,
  push: mockContinue,
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: (
    _fn: unknown,
    _deps: unknown,
    options?: { initResult?: unknown },
  ) => ({ result: options?.initResult }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useSignatureConfirm', () => ({
  useSignatureConfirm: jest.fn(),
}));
jest.mock('@onekeyhq/kit/src/hooks/useValidateMemoField', () => ({
  useValidateMemoField: jest.fn(),
}));
jest.mock('@onekeyhq/kit-bg/src/states/jotai/atoms', () => ({
  useInscriptionProtectionStateAtom: () => [{}],
}));
jest.mock(
  '../../../Home/components/HomeTokenListProvider/HomeTokenListProviderMirror',
  () => ({}),
);
jest.mock('../../../Prime/hooks/usePrimeFeatureAccess', () => ({
  usePrimeFeatureAccess: () => ({ getCachedAccess: () => ({}) }),
  isPrimeFreeTrialTravelMode: () => false,
}));
jest.mock('../../../ScanQrCode/utils/getAccountIdOnNetwork', () => ({}));
jest.mock('../../../StarknetPrivacy/utils/starknetPrivacySend', () => ({}));
jest.mock(
  '../../components/SendConfirmProvider/SendConfirmProviderMirror',
  () => ({}),
);
jest.mock('./RecipientQuickSelect', () => () => null);
jest.mock('./useWebDappRecipientOptions', () => ({
  useWebDappRecipientOptions: () => ({}),
}));
jest.mock('../../../Swap/pages/SwapProviderMirror', () => ({
  SwapProviderMirror: (props: { children: ReactNode }) => mockContainer(props),
}));
jest.mock('../../../Swap/hooks/useSwapAccount', () => ({
  useSwapAddressInfo: () => ({
    networkId: 'evm--1',
    activeAccount: { ready: true },
  }),
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap', () => ({
  useSwapManualSelectQuoteProvidersAtom: () => [undefined, mockContinue],
  useSwapQuoteCurrentSelectAtom: () => [],
  useSwapRecipientAddressSetting: () => [undefined, mockContinue],
  useSwapToAnotherAccountAddressAtom: () => [undefined, mockContinue],
  useSwapToAnotherAccountSwitch: () => [undefined, mockContinue],
}));
jest.mock('@onekeyhq/kit/src/states/jotai/contexts/swap/quoteProgress', () => ({
  buildSwapManualProviderSelectionIntent: jest.fn(),
}));

describe.each([
  ['Send', SendDataInputContainer],
  ['Swap', SwapToAnotherAddressModal],
] as const)('%s pasted recipient', (_, Page) => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(appLocale, 'getLocale').mockReturnValue('en-US');
  });
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['hd-keyless-1', EKeylessSunsetPhase.RecoveryOnly, 'keylessSunset'],
    ['hd-keyless-1', EKeylessSunsetPhase.Retired, 'keylessSunset'],
    ['hd-bot--hd-keyless-1--0', EKeylessSunsetPhase.Retired, 'bot'],
    ['hd-keyless-1', EKeylessSunsetPhase.Active, undefined],
    ['hd-2', EKeylessSunsetPhase.Retired, undefined],
  ] as const)(
    'checks the actual %s owner in %s',
    async (walletId, phase, reason) => {
      mockPhase = phase;
      mockLookup.mockResolvedValue([{ accountId: `${walletId}--evm` }]);
      render(<Page />);
      await act(async () => {
        fireEvent.click(screen.getByRole('button'));
      });
      expect(mockLookup).toHaveBeenCalledWith({
        networkId: 'evm--1',
        address: mockAddress.resolved,
      });
      if (reason) {
        expect(mockContinue).not.toHaveBeenCalled();
        expect(Toast.error).toHaveBeenCalledWith({
          title: getBotWalletDisabledMessage('beReceiver', reason),
        });
      } else {
        expect(Toast.error).not.toHaveBeenCalled();
        expect(mockContinue).toHaveBeenCalled();
      }
    },
  );
});
