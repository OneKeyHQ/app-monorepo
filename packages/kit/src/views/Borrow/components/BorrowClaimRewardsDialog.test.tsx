/** @jest-environment jsdom */

import type { ReactElement, ReactNode } from 'react';

import { act, render, screen } from '@testing-library/react';

import { OneKeyLocalError } from '@onekeyhq/shared/src/errors';
import {
  EAppEventBusNames,
  appEventBus,
} from '@onekeyhq/shared/src/eventBus/appEventBus';
import type {
  IEarnRewardClaimItem,
  IEarnRewardsDetails,
} from '@onekeyhq/shared/types/staking';

import { showBorrowClaimRewardsDialog } from './BorrowClaimRewardsDialog';

type IDialogConfig = {
  renderContent: ReactElement;
};

const mockDialogShow = jest.fn();
const mockDialogClose = jest.fn<Promise<void>, []>();
const mockIsTaskAccountCurrent = jest.fn<Promise<boolean>, unknown[]>();
let mockFooterOnConfirm: (() => Promise<void>) | undefined;

jest.mock('react-intl', () => ({
  useIntl: () => ({
    formatMessage: ({ id }: { id: string }) => id,
  }),
}));

jest.mock('@onekeyhq/components', () => {
  function Container({ children }: { children?: ReactNode }) {
    return <div>{children}</div>;
  }
  return {
    Button: ({
      children,
      disabled,
      onPress,
      testID,
    }: {
      children?: ReactNode;
      disabled?: boolean;
      onPress?: () => void;
      testID?: string;
    }) => (
      <button
        data-testid={testID}
        disabled={disabled}
        onClick={onPress}
        type="button"
      >
        {children}
      </button>
    ),
    Dialog: {
      Footer: ({
        confirmButtonProps,
        onConfirm,
        onConfirmText,
        showConfirmButton,
      }: {
        confirmButtonProps?: {
          disabled?: boolean;
          testID?: string;
        };
        onConfirm: () => Promise<void>;
        onConfirmText?: string;
        showConfirmButton?: boolean;
      }) => {
        mockFooterOnConfirm = onConfirm;
        if (showConfirmButton === false) {
          return null;
        }
        return (
          <button
            data-testid={confirmButtonProps?.testID}
            disabled={confirmButtonProps?.disabled}
            type="button"
          >
            {onConfirmText}
          </button>
        );
      },
      show: (config: IDialogConfig) => {
        mockDialogShow(config);
      },
      // The rewards list scrolls through Dialog.ScrollView so the sheet's drag
      // gesture and the list's scroll stay separate (OK-61140).
      ScrollView: Container,
    },
    ScrollView: Container,
    XStack: ({
      children,
      opacity,
    }: {
      children?: ReactNode;
      opacity?: number;
    }) => <div data-opacity={opacity}>{children}</div>,
    YStack: Container,
    useDialogInstance: () => ({
      close: mockDialogClose,
    }),
    useMedia: () => ({ gtMd: true }),
  };
});

jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: () => null,
}));

jest.mock('@onekeyhq/kit/src/views/Earn/tasks/taskAccount', () => ({
  isTaskAccountCurrent: (...args: unknown[]) =>
    mockIsTaskAccountCurrent(...args),
}));

jest.mock('@onekeyhq/shared/src/locale', () => ({
  ETranslations: {
    defi_claimable_rewards: 'defi_claimable_rewards',
    earn_claim: 'earn_claim',
  },
}));

jest.mock('@onekeyhq/shared/src/locale/appLocale', () => ({
  appLocale: {
    intl: {
      formatMessage: ({ id }: { id: string }) => id,
    },
  },
}));

jest.mock('@onekeyhq/shared/src/utils/openUrlUtils', () => ({
  openUrlExternal: jest.fn(),
}));

jest.mock('../../Staking/components/ProtocolDetails/EarnText', () => ({
  EarnText: ({ text }: { text: { text: string } }) => <span>{text.text}</span>,
}));

const claimItem: IEarnRewardClaimItem = {
  id: 'reward-1',
  title: { text: '1 ONE' },
  token: {
    networkId: 'evm--1',
    address: '0xToken',
    name: 'OneKey',
    symbol: 'ONE',
    decimals: 18,
    logoURI: 'https://example.com/token.png',
  },
  button: {
    type: 'claim',
    disabled: false,
    text: { text: 'Claim' },
  },
};

const rewardsDetails: IEarnRewardsDetails = {
  type: 'rewardsDetails',
  disabled: false,
  text: { text: 'Rewards' },
  data: {
    rewardsDetail: {
      claimable: [
        {
          items: [claimItem],
        },
      ],
      button: {
        type: 'claim',
        disabled: false,
        text: { text: 'Claim all' },
      },
    },
  },
};

function renderClaimDialog(
  onClaimAll: () => Promise<boolean | void>,
  identity?: { accountId: string; networkId: string; accountAddress: string },
) {
  showBorrowClaimRewardsDialog({
    rewardsDetails,
    onClaimItem: jest.fn(async () => undefined),
    onClaimAll,
    ...identity,
  });
  const config = mockDialogShow.mock.calls[0][0] as IDialogConfig;
  return render(config.renderContent);
}

function getFooterOnConfirm() {
  return mockFooterOnConfirm as () => Promise<void>;
}

describe('BorrowClaimRewardsDialog Claim All lifecycle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFooterOnConfirm = undefined;
    mockDialogClose.mockResolvedValue(undefined);
    mockIsTaskAccountCurrent.mockResolvedValue(true);
  });

  it('closes exactly once after Claim All navigation resolves', async () => {
    let resolveClaimAll!: () => void;
    const claimAllPromise = new Promise<void>((resolve) => {
      resolveClaimAll = resolve;
    });
    const onClaimAll = jest.fn(() => claimAllPromise);
    const view = renderClaimDialog(onClaimAll);
    mockDialogClose.mockImplementation(async () => {
      view.unmount();
    });

    let confirmPromise!: Promise<void>;
    act(() => {
      confirmPromise = getFooterOnConfirm()();
    });

    expect(onClaimAll).toHaveBeenCalledTimes(1);
    expect(mockDialogClose).not.toHaveBeenCalled();
    expect(
      screen.getByTestId<HTMLButtonElement>('borrow-claim-all-btn').disabled,
    ).toBe(true);

    await act(async () => {
      resolveClaimAll();
      await confirmPromise;
    });

    expect(mockDialogClose).toHaveBeenCalledTimes(1);
    expect(onClaimAll).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('borrow-claim-all-btn')).toBeNull();
  });

  it('keeps the dialog open and resets loading when Claim All rejects', async () => {
    const claimFailure = new Error('claim failed');
    const onClaimAll = jest.fn(() => Promise.reject(claimFailure));
    renderClaimDialog(onClaimAll);

    await act(async () => {
      await expect(getFooterOnConfirm()()).rejects.toBe(claimFailure);
    });

    expect(onClaimAll).toHaveBeenCalledTimes(1);
    expect(mockDialogClose).not.toHaveBeenCalled();
    expect(
      screen.getByTestId<HTMLButtonElement>('borrow-claim-all-btn').disabled,
    ).toBe(false);
  });
});

describe('BorrowClaimRewardsDialog risk disclaimer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFooterOnConfirm = undefined;
    mockDialogClose.mockResolvedValue(undefined);
    mockIsTaskAccountCurrent.mockResolvedValue(true);
  });

  it('stays open when Claim All reports the flow never started', async () => {
    // useUniversalBorrowClaim resolves false when the one-time disclaimer is
    // declined: nothing was submitted, so the rewards list must remain.
    const onClaimAll = jest.fn(async () => false);
    renderClaimDialog(onClaimAll);

    await act(async () => {
      await getFooterOnConfirm()();
    });

    expect(onClaimAll).toHaveBeenCalledTimes(1);
    expect(mockDialogClose).not.toHaveBeenCalled();
    expect(
      screen.getByTestId<HTMLButtonElement>('borrow-claim-all-btn').disabled,
    ).toBe(false);
  });

  it('closes an open rewards snapshot when the account changes', () => {
    renderClaimDialog(jest.fn(async () => false));
    act(() => {
      appEventBus.emitToSelf({
        type: EAppEventBusNames.AccountUpdate,
        payload: { isAccountDataChanged: true },
      });
    });
    expect(mockDialogClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the dialog open when an unrelated account update leaves its owner unchanged', async () => {
    renderClaimDialog(
      jest.fn(async () => false),
      {
        accountId: 'account-a',
        networkId: 'evm--1',
        accountAddress: '0xAaA',
      },
    );
    await act(async () => {
      appEventBus.emitToSelf({
        type: EAppEventBusNames.AccountUpdate,
        payload: { isAccountDataChanged: true },
      });
    });
    expect(mockIsTaskAccountCurrent).toHaveBeenCalledWith({
      accountId: 'account-a',
      networkId: 'evm--1',
      accountAddress: '0xAaA',
    });
    expect(mockDialogClose).not.toHaveBeenCalled();
  });

  it.each(['changed', 'unavailable'])(
    'closes when the bound account is %s',
    async (result) => {
      if (result === 'changed')
        mockIsTaskAccountCurrent.mockResolvedValue(false);
      else
        mockIsTaskAccountCurrent.mockRejectedValue(
          new OneKeyLocalError('unavailable'),
        );
      renderClaimDialog(
        jest.fn(async () => false),
        {
          accountId: 'account-a',
          networkId: 'evm--1',
          accountAddress: '0xAaA',
        },
      );
      await act(async () => {
        appEventBus.emitToSelf({
          type: EAppEventBusNames.AccountUpdate,
          payload: undefined,
        });
      });
      expect(mockDialogClose).toHaveBeenCalledTimes(1);
    },
  );

  it('ignores an older account check after a newer update has verified the owner', async () => {
    let finishFirst: (current: boolean) => void = () => undefined;
    mockIsTaskAccountCurrent
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = resolve;
          }),
      )
      .mockResolvedValueOnce(true);
    renderClaimDialog(
      jest.fn(async () => false),
      {
        accountId: 'account-a',
        networkId: 'evm--1',
        accountAddress: '0xAaA',
      },
    );
    await act(async () => {
      appEventBus.emitToSelf({
        type: EAppEventBusNames.AccountUpdate,
        payload: undefined,
      });
      appEventBus.emitToSelf({
        type: EAppEventBusNames.AccountUpdate,
        payload: undefined,
      });
    });
    await act(async () => {
      finishFirst(false);
    });
    expect(mockDialogClose).not.toHaveBeenCalled();
  });

  it('does not close after the dialog unmounts during an account check', async () => {
    let finish: (current: boolean) => void = () => undefined;
    mockIsTaskAccountCurrent.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const view = renderClaimDialog(
      jest.fn(async () => false),
      {
        accountId: 'account-a',
        networkId: 'evm--1',
        accountAddress: '0xAaA',
      },
    );
    act(() => {
      appEventBus.emitToSelf({
        type: EAppEventBusNames.AccountUpdate,
        payload: undefined,
      });
    });
    view.unmount();
    await act(async () => {
      finish(false);
    });
    expect(mockDialogClose).not.toHaveBeenCalled();
  });

  it('closes when a claim discovers that its account has changed', async () => {
    renderClaimDialog(async () => {
      throw new OneKeyLocalError('Borrow transaction confirmation expired');
    });
    await act(async () => {
      await getFooterOnConfirm()();
    });
    expect(mockDialogClose).toHaveBeenCalledTimes(1);
  });
});

const secondItem: IEarnRewardClaimItem = {
  ...claimItem,
  id: 'reward-2',
  title: { text: '2 TWO' },
};

const detailsWith = ({
  claimAll = true,
  claimAllDisabled = false,
  disabled = false,
}: {
  claimAll?: boolean;
  claimAllDisabled?: boolean;
  disabled?: boolean;
} = {}): IEarnRewardsDetails => ({
  ...rewardsDetails,
  disabled,
  data: {
    rewardsDetail: {
      claimable: [{ items: [claimItem, secondItem] }],
      button: claimAll
        ? {
            type: 'claim',
            disabled: claimAllDisabled,
            text: { text: 'Claim all' },
          }
        : undefined,
    },
  },
});

function renderDialog({
  details,
  pendingClaimIds,
  oneClaim,
  onClaimAll = jest.fn(async () => undefined),
}: {
  details: IEarnRewardsDetails;
  pendingClaimIds?: string[];
  oneClaim?: boolean;
  onClaimAll?: () => Promise<boolean | void>;
}) {
  showBorrowClaimRewardsDialog({
    rewardsDetails: details,
    pendingClaimIds,
    oneClaim,
    onClaimItem: jest.fn(async () => undefined),
    onClaimAll,
  });
  const config = mockDialogShow.mock.calls[0][0] as IDialogConfig;
  return render(config.renderContent);
}

const footerClaim = () =>
  screen.queryByTestId<HTMLButtonElement>('borrow-claim-all-btn');
const rowOpacity = (title: string) =>
  screen
    .getByText(title)
    .closest('[data-opacity]')
    ?.getAttribute('data-opacity');

describe('BorrowClaimRewardsDialog server-driven list (PORT-15)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFooterOnConfirm = undefined;
    mockDialogClose.mockResolvedValue(undefined);
  });

  it("labels the footer Claim, not the server's claim-all text", () => {
    renderDialog({ details: detailsWith() });
    expect(footerClaim()?.textContent).toBe('earn_claim');
  });

  it('draws no row buttons when one claim covers the list', () => {
    renderDialog({ details: detailsWith() });
    expect(screen.queryAllByTestId('borrow-claim-item-btn')).toHaveLength(0);
  });

  it('keeps row buttons when the server sends no claim-all button', () => {
    renderDialog({ details: detailsWith({ claimAll: false }) });
    expect(screen.queryAllByTestId('borrow-claim-item-btn')).toHaveLength(2);
    expect(footerClaim()).toBeNull();
  });

  it('still holds the claim back while a reward is being claimed', () => {
    renderDialog({ details: detailsWith(), pendingClaimIds: ['reward-1'] });
    expect(footerClaim()?.disabled).toBe(true);
  });
});

describe('BorrowClaimRewardsDialog one claim (MANAGE-05)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFooterOnConfirm = undefined;
    mockDialogClose.mockResolvedValue(undefined);
  });

  it('lists every reward without row buttons and one Claim', () => {
    renderDialog({ details: detailsWith({ claimAll: false }), oneClaim: true });
    expect(screen.queryAllByTestId('borrow-claim-item-btn')).toHaveLength(0);
    expect(screen.getByText('1 ONE')).toBeTruthy();
    expect(screen.getByText('2 TWO')).toBeTruthy();
    expect(footerClaim()?.textContent).toBe('earn_claim');
    expect(footerClaim()?.disabled).toBe(false);
  });

  it('claims the others while one reward is already being claimed', async () => {
    const onClaimAll = jest.fn(async () => undefined);
    renderDialog({
      details: detailsWith(),
      pendingClaimIds: ['reward-1'],
      oneClaim: true,
      onClaimAll,
    });
    expect(rowOpacity('1 ONE')).toBe('0.5');
    expect(rowOpacity('2 TWO')).toBe('1');
    expect(footerClaim()?.disabled).toBe(false);
    await act(async () => {
      await getFooterOnConfirm()();
    });
    expect(onClaimAll).toHaveBeenCalledTimes(1);
    expect(mockDialogClose).toHaveBeenCalledTimes(1);
  });

  it('disables Claim when every reward is already being claimed', async () => {
    const onClaimAll = jest.fn(async () => undefined);
    renderDialog({
      details: detailsWith(),
      pendingClaimIds: ['reward-1', 'reward-2'],
      oneClaim: true,
      onClaimAll,
    });
    expect(footerClaim()?.disabled).toBe(true);
    await act(async () => {
      await getFooterOnConfirm()();
    });
    expect(onClaimAll).not.toHaveBeenCalled();
  });

  it.each([
    ['the server disables the rewards', { disabled: true }],
    ['the server disables its claim-all button', { claimAllDisabled: true }],
  ])('disables Claim when %s', (_label, options) => {
    renderDialog({ details: detailsWith(options), oneClaim: true });
    expect(footerClaim()?.disabled).toBe(true);
  });
});
