/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render } from '@testing-library/react';

import { ETranslations } from '@onekeyhq/shared/src/locale';

import { USDaiNetworkFees } from './USDaiNetworkFees';

jest.mock('react-intl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id }),
}));
jest.mock('@onekeyhq/components', () => {
  const Content = ({ children }: { children: ReactNode }) => children;
  return { NumberSizeableText: Content, SizableText: Content, XStack: Content };
});

it('labels a sponsored swap separately from unquoted approval, mint and stake fees', () => {
  const props = {
    swapFee: 0,
    currency: '$',
    needsSwapApproval: false,
    mintLabel: 'Mint',
  };
  const { container, rerender } = render(
    <USDaiNetworkFees {...props} route="route_c_pyusd_mint" />,
  );
  expect(container.textContent).toContain(
    `${ETranslations.global_swap} · ${ETranslations.global_est_network_fee}0`,
  );
  expect(container.textContent).toContain(
    `${ETranslations.global_approve} · Mint · ${ETranslations.earn_deposit} · ${ETranslations.tx_confirm_fee_unavailable__title}`,
  );
  rerender(
    <USDaiNetworkFees
      {...props}
      route="route_c_pyusd_mint"
      resumeFrom="USDai"
    />,
  );
  expect(container.textContent).not.toContain(ETranslations.global_swap);
  expect(container.textContent).not.toContain('Mint');
  expect(container.textContent).toContain(ETranslations.earn_deposit);
  rerender(<USDaiNetworkFees {...props} route="route_a_direct_susdai" />);
  expect(container.textContent).not.toContain(
    ETranslations.tx_confirm_fee_unavailable__title,
  );
});
