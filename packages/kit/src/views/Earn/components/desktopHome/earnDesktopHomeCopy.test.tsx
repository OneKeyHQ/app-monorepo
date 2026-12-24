/** @jest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { IntlProvider, createIntl } from 'react-intl';

import { ETranslations } from '@onekeyhq/shared/src/locale';
import { loadLocaleMessages } from '@onekeyhq/shared/src/locale/localeLoaders';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import {
  createEarnDesktopHomeCopy,
  useEarnDesktopHomeCopy,
} from './earnDesktopHomeCopy';

function Copy() {
  const copy = useEarnDesktopHomeCopy();
  return (
    <>
      <span data-testid="stage">{copy.guideTitle}</span>
      <span data-testid="switch-account">{copy.switchAccount}</span>
      <span data-testid="borrowed">{copy.loanDone('100 USDC', 'Aave')}</span>
    </>
  );
}

it('updates the guide, account action and loan receipt when the locale changes', async () => {
  const [enUS, frFR, zhCN] = await Promise.all([
    loadLocaleMessages('en-US'),
    loadLocaleMessages('fr-FR'),
    loadLocaleMessages('zh-CN'),
  ]);
  const { rerender } = render(
    <IntlProvider locale="en-US" messages={enUS}>
      <Copy />
    </IntlProvider>,
  );
  expect(screen.getByTestId('stage').textContent).toBe(
    'Start earning in 4 steps',
  );
  expect(screen.getByTestId('switch-account').textContent).toBe(
    'Switch account',
  );
  expect(screen.getByTestId('borrowed').textContent).toContain(
    '100 USDC borrowed on Aave',
  );

  rerender(
    <IntlProvider locale="zh-CN" messages={zhCN}>
      <Copy />
    </IntlProvider>,
  );
  expect(screen.getByTestId('stage').textContent).toBe('4 步开始赚币');
  expect(screen.getByTestId('switch-account').textContent).toBe('切换账户');
  expect(screen.getByTestId('borrowed').textContent).toContain(
    '已在 Aave 借入 100 USDC',
  );

  rerender(
    <IntlProvider locale="fr-FR" messages={frFR}>
      <Copy />
    </IntlProvider>,
  );
  expect(screen.getByTestId('stage').textContent).toBe(
    frFR.earn_guide_title__title,
  );
  expect(screen.getByTestId('switch-account').textContent).toBe(
    'Changer de compte',
  );
  expect(screen.getByTestId('borrowed').textContent).toContain('100 USDC');
  expect(screen.getByTestId('borrowed').textContent).toContain('Aave');
});

it('uses the same no-loan message on every platform, native included', async () => {
  const messages = await loadLocaleMessages('en-US');
  const copy = createEarnDesktopHomeCopy(
    createIntl({ locale: 'en-US', messages }),
  );
  expect(copy.assetSelectNoLoan).toBe(
    messages[ETranslations.earn_loan_no_market_for_token__msg],
  );
  const wasNative = platformEnv.isNative;
  platformEnv.isNative = true;
  try {
    // P454 = D454: the phone's selector says what the desktop's does
    expect(copy.assetSelectNoLoan).toBe(
      messages[ETranslations.earn_loan_no_market_for_token__msg],
    );
  } finally {
    platformEnv.isNative = wasNative;
  }
});
