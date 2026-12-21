import type { ReactElement } from 'react';

import type {
  ICheckAmountAlert,
  IEarnText,
} from '@onekeyhq/shared/types/staking';

import { getCheckAmountAlertProps } from './EarnText';

jest.mock('@onekeyhq/kit/src/components/HyperlinkText', () => ({
  FormatHyperlinkText: () => null,
}));

describe('getCheckAmountAlertProps', () => {
  it('shows a text that comes twice only once', () => {
    const text = { text: 'Stake 0.1 ETH or more.' };
    const description = { text: 'Smaller amounts earn nothing.' };
    const read = (alert: Pick<ICheckAmountAlert, 'title' | 'description'>) => {
      const { renderTitle, descriptionComponent } = getCheckAmountAlertProps({
        type: 'warning',
        text,
        ...alert,
      });
      const rows: ReactElement<{ text?: IEarnText }>[] = [
        renderTitle({}),
        ...(descriptionComponent ?? []),
      ];
      return rows.map(({ props }) => props.text?.text);
    };

    expect(read({ title: { ...text } })).toEqual([text.text]);
    expect(read({ description: { ...text } })).toEqual([text.text]);
    expect(read({ title: { ...text }, description })).toEqual([
      text.text,
      description.text,
    ]);
    expect(read({ title: { text: 'Too little' }, description })).toEqual([
      'Too little',
      text.text,
      description.text,
    ]);
  });

  it('has the texts read out without what draws them', () => {
    expect(
      getCheckAmountAlertProps({
        type: 'warning',
        title: { text: '<bold>Minimum amount</bold>' },
        text: {
          text: 'Stake <red>0.1 ETH</red> or more. <url>https://help.onekey.so/articles/1<underline>Learn more</underline></url>',
        },
        description: { text: '' },
      }).announce,
    ).toBe('Minimum amount\nStake 0.1 ETH or more. Learn more');
  });
});
