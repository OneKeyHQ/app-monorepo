/** @jest-environment jsdom */
/* eslint-disable import/first */

import type { ComponentProps, ReactNode } from 'react';

const mockSpecialProps = jest.fn<
  void,
  [ComponentProps<typeof SpecialManageContent>]
>();

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => ({
  YStack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceSend: {}, serviceStaking: {} },
}));
jest.mock('@onekeyhq/shared/src/logger/logger', () => ({
  defaultLogger: { staking: { page: { workflowDiagnostic: jest.fn() } } },
}));
jest.mock('@onekeyhq/kit/src/hooks/useAppNavigation', () => ({
  __esModule: true,
  default: () => ({ pushModal: jest.fn() }),
}));
jest.mock('@onekeyhq/kit/src/hooks/usePromiseResult', () => ({
  usePromiseResult: () => ({ result: undefined }),
}));
jest.mock('@onekeyhq/kit/src/views/Earn/components/RiskNoticeDialog', () => ({
  showRiskNoticeDialogBeforeDepositOrWithdraw: jest.fn(),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/showKYCDialog',
  () => ({ showConfirmDialogAsync: jest.fn() }),
);
jest.mock(
  '@onekeyhq/kit/src/views/Earn/components/EarnFundingUnknownNotice',
  () => ({
    EarnFundingUnknownNotice: ({ testID }: { testID?: string }) => (
      <p>{testID}</p>
    ),
  }),
);
jest.mock('../../../hooks/useUniversalHooks', () => ({
  useUniversalStake: () => jest.fn(),
  useUniversalWithdraw: () => jest.fn(),
}));
jest.mock('./SpecialManageContent', () => ({
  SpecialManageContent: (
    props: ComponentProps<typeof SpecialManageContent>,
  ) => {
    mockSpecialProps(props);
    return <>{props.beforeFooter}</>;
  },
}));

import { act, render, screen } from '@testing-library/react';

import {
  getWithdrawSendKey,
  withdrawSendRegistry,
} from '../../../earnWithdrawTask/withdrawSendRegistry';

import { AdaManageContent } from './AdaManageContent';

import type { SpecialManageContent } from './SpecialManageContent';

const networkId = 'ada--0';
const address = 'addr1qx';
const earnAccount = {
  walletId: 'hd-1',
  accountId: 'account-1',
  networkId,
  accountAddress: address,
  account: {
    id: 'account-1',
    name: 'Account 1',
    type: undefined,
    path: '',
    coinType: '1815',
    impl: 'ada',
    pub: '',
    address,
    addressDetail: {
      isValid: true,
      networkId,
      address,
      baseAddress: address,
      normalizedAddress: address,
      displayAddress: address,
      allowEmptyAddress: false,
    },
  },
};
const key = getWithdrawSendKey({
  accountId: 'account-1',
  networkId,
  provider: 'everstake',
});
const lastUndelegate = () =>
  mockSpecialProps.mock.lastCall?.[0].buttonConfig?.buttons.secondary;

function renderAda(beforeFooter?: ReactNode) {
  render(
    <AdaManageContent
      networkId={networkId}
      symbol="ADA"
      provider="everstake"
      earnAccount={earnAccount}
      beforeFooter={beforeFooter ? <>{beforeFooter}</> : undefined}
      managePageData={{
        undelegate: {
          type: 'undelegate',
          disabled: false,
          text: { text: 'Undelegate' },
        },
      }}
    />,
  );
}

beforeEach(() => {
  mockSpecialProps.mockClear();
});
afterEach(() => {
  const blocked = withdrawSendRegistry.findBlocked(key);
  if (blocked) {
    act(() => {
      withdrawSendRegistry.settle(key, blocked.attemptId);
    });
  }
});

// WD-FOREIGN-3: the same withdrawal cannot be sent twice while one may
// already be out
it('holds Undelegate while a withdrawal of this position is unknown', () => {
  renderAda();
  expect(lastUndelegate()?.disabled).toBe(false);
  expect(screen.queryByText('withdraw-unknown')).toBeNull();
  act(() =>
    withdrawSendRegistry.block(key, 'unknown-send', {
      accountId: 'account-1',
      networkId,
      uuids: ['u1'],
    }),
  );
  expect(lastUndelegate()?.disabled).toBe(true);
  expect(screen.getByText('withdraw-unknown')).toBeTruthy();
  act(() => {
    withdrawSendRegistry.settle(key, 'unknown-send');
  });
  expect(lastUndelegate()?.disabled).toBe(false);
  expect(screen.queryByText('withdraw-unknown')).toBeNull();
});

it("keeps the page's own notice above the hold's", () => {
  renderAda(<p>page-notice</p>);
  act(() =>
    withdrawSendRegistry.block(key, 'unknown-send', {
      accountId: 'account-1',
      networkId,
      uuids: ['u1'],
    }),
  );
  const page = screen.getByText('page-notice');
  const hold = screen.getByText('withdraw-unknown');
  expect(
    page.compareDocumentPosition(hold) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});
