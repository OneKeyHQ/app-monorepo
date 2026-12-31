import { act, renderHook } from '@testing-library/react-native';
import BigNumber from 'bignumber.js';

import { PERPS_NETWORK_ID } from '@onekeyhq/shared/src/consts/perp';
import { USDC_TOKEN_INFO } from '@onekeyhq/shared/types/hyperliquid/perp.constants';

import { getPerpsDepositMinimumCheck } from './depositTokenDisplayUtils';
import { usePerpsAmountInput } from './usePerpsAmountInput';

const initialProps: Parameters<typeof usePerpsAmountInput>[0] = {
  unit: 'usd',
  tokenPrice: '0.999894',
  tokenDecimals: 6,
};

const arbUsdc = {
  networkId: PERPS_NETWORK_ID,
  contractAddress: USDC_TOKEN_INFO.address.toLowerCase(),
  decimals: USDC_TOKEN_INFO.decimals,
};

describe('usePerpsAmountInput', () => {
  it.each([
    ['5', true],
    ['4.999999', false],
  ] as const)(
    'keeps Max at %s Arbitrum USDC despite the rounded USD display',
    (balance, valid) => {
      const { result, rerender } = renderHook(usePerpsAmountInput, {
        initialProps,
      });
      act(() =>
        result.current.setDepositShortcutAmount(
          new BigNumber(balance),
          arbUsdc,
        ),
      );
      expect(result.current.amount).toBe('5.00');
      expect(result.current.convertedAmount).toBe(balance);
      expect(result.current.tokenAmount).toBe(balance);
      expect(
        getPerpsDepositMinimumCheck({
          inputAmount: result.current.source.amount,
          isUsdInput: result.current.source.unit === 'usd',
          token: { ...arbUsdc, price: initialProps.tokenPrice },
          tokenAmount: result.current.tokenAmount,
        }).value,
      ).toBe(valid);

      const abovePeg = { ...initialProps, tokenPrice: '1.001' };
      rerender(abovePeg);
      expect(result.current.tokenAmount).toBe(balance);
      rerender({ ...abovePeg, unit: 'token' });
      expect(result.current.amount).toBe(balance);
      rerender(abovePeg);
      act(() => result.current.setAmount('5'));
      expect(result.current.tokenAmount).toBe('4.995004');
    },
  );

  it.each([
    { ...arbUsdc, networkId: 'evm--1' },
    { ...arbUsdc, contractAddress: '' },
  ])('keeps USD Max rounded down for swap deposits on $networkId', (token) => {
    const { result } = renderHook(usePerpsAmountInput, { initialProps });
    act(() => result.current.setDepositShortcutAmount(new BigNumber(5), token));
    expect(result.current.source.unit).toBe('usd');
    expect(result.current.amount).toBe('4.99');
    expect(result.current.tokenAmount).toBe('4.990528');
  });

  it('clears token input when switching to another token on the same network', () => {
    const { result, rerender } = renderHook(usePerpsAmountInput, {
      initialProps: { ...initialProps, resetKey: 'evm--1::USDC' },
    });
    act(() => result.current.setAmount('62.161578'));
    rerender({ ...initialProps, resetKey: 'evm--1::ETH' });
    expect(result.current.amount).toBe('');
    expect(result.current.source.amount).toBe('');
    expect(result.current.tokenAmountBN.isZero()).toBe(true);
  });

  it('preserves both the entered USD amount and transfer quantity over repeated switches', () => {
    const { result, rerender } = renderHook(usePerpsAmountInput, {
      initialProps,
    });
    act(() => result.current.setAmount('3.04'));
    const quantity = result.current.tokenAmountBN.toFixed();

    for (let i = 0; i < 20; i += 1) {
      rerender({ ...initialProps, unit: 'token' });
      expect(result.current.amount).toBe('3.040322');
      expect(result.current.tokenAmountBN.toFixed()).toBe(quantity);
      rerender(initialProps);
      expect(result.current.amount).toBe('3.04');
      expect(result.current.tokenAmountBN.toFixed()).toBe(quantity);
    }
  });

  it('retains full token precision when USD is only a rounded display', () => {
    const { result, rerender } = renderHook(usePerpsAmountInput, {
      initialProps: { ...initialProps, unit: 'token' },
    });
    act(() => result.current.setAmount('3.040322'));
    rerender(initialProps);
    expect(result.current.amount).toBe('3.04');
    expect(result.current.tokenAmountBN.toFixed()).toBe('3.040322');
    rerender({ ...initialProps, unit: 'token' });
    expect(result.current.amount).toBe('3.040322');
  });

  it('uses edits in the newly selected unit as the new source', () => {
    const { result, rerender } = renderHook(usePerpsAmountInput, {
      initialProps,
    });
    act(() => result.current.setAmount('3.04'));
    rerender({ ...initialProps, unit: 'token' });
    act(() => result.current.setAmount('10'));
    rerender(initialProps);
    expect(result.current.amount).toBe('10.00');
    expect(result.current.tokenAmountBN.toFixed()).toBe('10');
    act(() => result.current.setAmount('4.50'));
    rerender({ ...initialProps, unit: 'token' });
    rerender(initialProps);
    expect(result.current.amount).toBe('4.50');
    act(() => result.current.setAmount(''));
    rerender({ ...initialProps, unit: 'token' });
    expect(result.current.amount).toBe('');
    expect(result.current.tokenAmountBN.isZero()).toBe(true);
  });

  it('revalues the original input on a price refresh, without compounding rounding', () => {
    const { result, rerender } = renderHook(usePerpsAmountInput, {
      initialProps,
    });
    act(() => result.current.setAmount('3.04'));
    rerender({ ...initialProps, unit: 'token', tokenPrice: '0.99' });
    expect(result.current.amount).toBe('3.070707');
    rerender({ ...initialProps, tokenPrice: '0.99' });
    expect(result.current.amount).toBe('3.04');
  });

  it('checks the truncated Arbitrum USDC transfer after a price refresh or unit switch', () => {
    const { result, rerender } = renderHook(usePerpsAmountInput, {
      initialProps,
    });
    act(() => result.current.setAmount('5'));
    const minimum = (price?: string) => {
      const { source, tokenAmount } = result.current;
      return getPerpsDepositMinimumCheck({
        inputAmount: source.amount,
        isUsdInput: source.unit === 'usd',
        tokenAmount,
        token: { ...arbUsdc, price },
      });
    };
    expect(minimum(initialProps.tokenPrice).value).toBe(true);
    rerender({ ...initialProps, tokenPrice: undefined });
    expect(minimum(undefined).value).toBe(false);
    rerender({ ...initialProps, tokenPrice: '1' });
    expect(result.current.tokenAmount).toBe('5');
    expect(minimum('1').value).toBe(true);
    rerender({ ...initialProps, tokenPrice: '1.00000001' });
    expect(result.current.tokenAmount).toBe('4.999999');
    expect(minimum('1.00000001').value).toBe(false);
    const abovePeg = { ...initialProps, tokenPrice: '1.001' };
    rerender(abovePeg);
    expect(result.current.tokenAmount).toBe('4.995004');
    expect(minimum(abovePeg.tokenPrice)).toEqual({
      value: false,
      minFromTokenAmount: '5',
    });
    rerender({ ...abovePeg, unit: 'token' });
    expect(minimum(abovePeg.tokenPrice).value).toBe(false);
    act(() => result.current.setAmount('5'));
    rerender({ ...initialProps, unit: 'token' });
    expect(minimum(initialProps.tokenPrice).value).toBe(true);
  });

  it('keeps minimum validation based on the input instead of the truncated token display', () => {
    const { result, rerender } = renderHook(usePerpsAmountInput, {
      initialProps,
    });
    act(() => result.current.setAmount('5'));
    rerender({ ...initialProps, unit: 'token' });
    expect(
      new BigNumber(result.current.amount)
        .multipliedBy(initialProps.tokenPrice ?? '0')
        .lt(5),
    ).toBe(true);
    expect(
      getPerpsDepositMinimumCheck({
        inputAmount: result.current.source.amount,
        isUsdInput: result.current.source.unit === 'usd',
        tokenAmount: result.current.tokenAmount,
        token: {
          networkId: 'evm--1',
          contractAddress: '',
          price: initialProps.tokenPrice,
          decimals: 6,
        },
      }).value,
    ).toBe(true);
  });

  it('does not increase a full token balance when the USD display rounds up', () => {
    const props = { ...initialProps, tokenPrice: '3210.57', tokenDecimals: 18 };
    const { result, rerender } = renderHook(usePerpsAmountInput, {
      initialProps: { ...props, unit: 'token' },
    });
    const balance = '0.123456789012345678';
    act(() => result.current.setAmount(balance));
    rerender(props);
    expect(result.current.tokenAmountBN.toFixed()).toBe(balance);
    rerender({ ...props, unit: 'token' });
    expect(result.current.amount).toBe(balance);
  });

  it('preserves partial input and clears the old source when the form resets', () => {
    const { result, rerender } = renderHook(usePerpsAmountInput, {
      initialProps,
    });
    act(() => result.current.setAmount('0.'));
    expect(result.current.amount).toBe('0.');
    act(() => result.current.setAmount('12.30'));
    rerender({ ...initialProps, unit: 'token' });
    act(() => result.current.setAmount(''));
    rerender({ ...initialProps, tokenPrice: '2000', tokenDecimals: 18 });
    expect(result.current.amount).toBe('');
    expect(result.current.tokenAmountBN.isZero()).toBe(true);
    act(() => result.current.setAmount('10'));
    rerender({
      ...initialProps,
      unit: 'token',
      tokenPrice: '2000',
      tokenDecimals: 18,
    });
    expect(result.current.amount).toBe('0.005');
  });
});
