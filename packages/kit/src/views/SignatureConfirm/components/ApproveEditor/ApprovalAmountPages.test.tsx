/** @jest-environment jsdom */
import type { PropsWithChildren } from 'react';

import { act, fireEvent, render, screen } from '@testing-library/react';
import { createStore } from 'jotai';

import backgroundApiProxy from '@onekeyhq/kit/src/background/instance/backgroundApiProxy';
import {
  ProviderJotaiContextSignatureConfirm,
  decodedTxsInitAtom,
  tokenApproveInfoAtom,
  unsignedTxsAtom,
} from '@onekeyhq/kit/src/states/jotai/contexts/signatureConfirm';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IDisplayComponentApprove } from '@onekeyhq/shared/types/signatureConfirm';
import { EApproveType } from '@onekeyhq/shared/types/tx';

import {
  ApprovalAmountChoices,
  ApprovalAmountCustom,
} from './ApprovalAmountPages';

jest.mock('@onekeyhq/components', () => ({
  Icon: () => null,
  Input: ({
    value,
    onChangeText,
    'aria-label': label,
  }: {
    value: string;
    onChangeText: (text: string) => void;
    'aria-label': string;
  }) => (
    <input
      aria-label={label}
      value={value}
      onChange={(event) => onChangeText(event.target.value)}
    />
  ),
  NumberSizeableText: () => null,
  SizableText: () => null,
  Skeleton: { BodyMd: () => null },
  XStack: ({ children }: PropsWithChildren) => children,
  YStack: ({ children }: PropsWithChildren) => children,
}));
jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/kit/src/hooks/useTokenApproveAllowance', () => ({
  useTokenApproveAllowance: () => ({}),
}));
jest.mock('@onekeyhq/kit/src/background/instance/backgroundApiProxy', () => ({
  __esModule: true,
  default: { serviceSend: { updateUnsignedTx: jest.fn() } },
}));
jest.mock('../ConfirmSheet/ConfirmModalSize', () => ({}));
jest.mock('../SignatureConfirmPage/SignatureConfirmMenu', () => ({}));
jest.mock('../SignatureConfirmPage/SignatureConfirmRow', () => ({
  SignatureConfirmChoice: ({
    label,
    onPress,
  }: {
    label: string;
    onPress: () => void;
  }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));

const service = jest.mocked(backgroundApiProxy.serviceSend);
const asked = { uuid: 'request', encodedTx: 'asked for' };
const edited = { uuid: 'request', encodedTx: 'edited' };
const next = { uuid: 'next', encodedTx: 'the next one' };

// The site asked for 1, the request carries 5 now: the site's amount is the one to pick.
const approval = {
  amountParsed: '5',
  isInfiniteAmount: false,
  approveType: EApproveType.Approve,
  token: { info: { address: '0x1', decimals: 18, symbol: 'TEST' } },
} as unknown as IDisplayComponentApprove;

function openChoices() {
  const store = createStore();
  store.set(unsignedTxsAtom(), [asked]);
  store.set(decodedTxsInitAtom(), true);
  store.set(tokenApproveInfoAtom(), {
    originalAllowance: '1',
    originalIsUnlimited: false,
  });
  const onClose = jest.fn();
  render(
    <ProviderJotaiContextSignatureConfirm store={store}>
      <ApprovalAmountChoices
        accountId="test"
        networkId="evm--1"
        approval={approval}
        onClose={onClose}
        onOpenCustom={jest.fn()}
      />
    </ProviderJotaiContextSignatureConfirm>,
  );
  const pickSiteAmount = () =>
    fireEvent.click(
      screen.getByText('tx_confirm_approval_site_request__title'),
    );
  return { store, onClose, pickSiteAmount };
}

beforeEach(() => {
  service.updateUnsignedTx.mockReset();
});

it('goes back at once, with nothing to send until the amount is in the request', async () => {
  const pending = Promise.withResolvers<typeof edited>();
  service.updateUnsignedTx.mockReturnValueOnce(pending.promise);
  const { store, onClose, pickSiteAmount } = openChoices();

  pickSiteAmount();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(store.get(decodedTxsInitAtom())).toBe(false);
  expect(store.get(unsignedTxsAtom())).toEqual([asked]);

  await act(async () => pending.resolve(edited));
  expect(store.get(unsignedTxsAtom())).toEqual([edited]);
  // The page reads it again, and only then is there something to send.
  expect(store.get(decodedTxsInitAtom())).toBe(false);
});

it('leaves the next request in a row alone', async () => {
  const pending = Promise.withResolvers<typeof edited>();
  service.updateUnsignedTx.mockReturnValueOnce(pending.promise);
  const { store, pickSiteAmount } = openChoices();

  pickSiteAmount();
  store.set(unsignedTxsAtom(), [next]);
  await act(async () => pending.resolve(edited));
  expect(store.get(unsignedTxsAtom())).toEqual([next]);
});

it('takes one amount at a time', async () => {
  const pending = Promise.withResolvers<typeof edited>();
  service.updateUnsignedTx.mockReturnValueOnce(pending.promise);
  const { store, pickSiteAmount } = openChoices();

  pickSiteAmount();
  pickSiteAmount();
  expect(service.updateUnsignedTx.mock.calls).toHaveLength(1);
  await act(async () => pending.resolve(edited));
  expect(store.get(unsignedTxsAtom())).toEqual([edited]);
});

describe('the custom amount', () => {
  const UNLIMITED = ETranslations.swap_page_provider_approve_amount_un_limit;
  const openCustom = (approveType = EApproveType.Approve, decimals = 18) => {
    const store = createStore();
    store.set(unsignedTxsAtom(), [asked]);
    render(
      <ProviderJotaiContextSignatureConfirm store={store}>
        <ApprovalAmountCustom
          accountId="test"
          networkId="evm--1"
          approval={
            {
              ...approval,
              approveType,
              token: { info: { ...approval.token.info, decimals } },
            } as IDisplayComponentApprove
          }
          onSaved={jest.fn()}
          onSaveChange={jest.fn()}
        />
      </ProviderJotaiContextSignatureConfirm>,
    );
    const field = screen.getByRole('textbox');
    const type = (text: string) =>
      fireEvent.change(field, { target: { value: text } });
    return { field: field as HTMLInputElement, type };
  };

  it('says Unlimited from the unlimited threshold on, as today’s editor does', () => {
    const { field, type } = openCustom();
    type('9999999999999');
    expect(field.value).toBe('9999999999999');
    type('20000000000000');
    expect(field.value).toBe(UNLIMITED);
    // Typing after it, before it or inside it starts the number again with what was typed.
    type(`${UNLIMITED}5`);
    expect(field.value).toBe('5');
    type('20000000000000');
    type(`7${UNLIMITED}`);
    expect(field.value).toBe('7');
    type('20000000000000');
    type(`${UNLIMITED.slice(0, 4)}8${UNLIMITED.slice(4)}`);
    expect(field.value).toBe('8');
    // Typing over it all replaces it.
    type('20000000000000');
    type('9');
    expect(field.value).toBe('9');
    // Deleting from it clears the field.
    type('20000000000000');
    type(UNLIMITED.slice(0, -1));
    expect(field.value).toBe('');
  });

  it('keeps saying Unlimited after an edit the amount can’t take', () => {
    // A token with no decimals takes no decimal point.
    const { field, type } = openCustom(EApproveType.Approve, 0);
    type('20000000000000');
    type(`${UNLIMITED}.`);
    expect(field.value).toBe(UNLIMITED);
  });

  it('keeps an increase as typed, since it adds to the allowance', () => {
    const { field, type } = openCustom(EApproveType.IncreaseAllowance);
    type('20000000000000');
    expect(field.value).toBe('20000000000000');
  });
});
