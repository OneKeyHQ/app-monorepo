/** @jest-environment jsdom */

import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import type { IStakeEarnDetail } from '@onekeyhq/shared/types/staking';

import {
  VaultFactsRow,
  buildVaultFacts,
  formatFactShare,
} from './VaultFactsRow';

jest.mock('@onekeyhq/components', () => {
  const Box = ({
    children,
    testID,
    horizontal,
  }: {
    children?: ReactNode;
    testID?: string;
    horizontal?: boolean;
  }) => (
    <div data-testid={testID} data-horizontal={horizontal ? 'yes' : undefined}>
      {children}
    </div>
  );
  const Text = ({ children }: { children?: ReactNode }) => (
    <span>{children}</span>
  );
  // The parts show beside their trigger, so a test can read both
  const Tooltip = ({
    renderTrigger,
    renderContent,
  }: {
    renderTrigger: ReactNode;
    renderContent: ReactNode;
  }) => (
    <div data-testid="fact-tooltip">
      {renderTrigger}
      {renderContent}
    </div>
  );
  const Popover = ({
    title,
    renderTrigger,
    renderContent,
  }: {
    title: string;
    renderTrigger: ReactNode;
    renderContent: ReactNode;
  }) => (
    <div data-testid="fact-popover" data-title={title}>
      {renderTrigger}
      {renderContent}
    </div>
  );
  return {
    ScrollView: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    SizableText: Text,
    Tooltip,
    Popover,
  };
});
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/DottedUnderline',
  () => ({ DOTTED_UNDERLINE_PROPS: {}, DottedRule: () => null }),
);
jest.mock('@onekeyhq/kit/src/components/Token', () => ({
  Token: ({ tokenImageUri }: { tokenImageUri?: string }) => (
    <img alt="" data-testid="fact-logo" src={tokenImageUri} />
  ),
}));
jest.mock(
  '@onekeyhq/kit/src/views/Staking/components/ProtocolDetails/EarnText',
  () => ({
    EarnText: ({
      text,
      color,
      size,
    }: {
      text?: { text: string; color?: string; size?: string };
      color?: string;
      size?: string;
    }) => (
      <span data-color={text?.color ?? color} data-size={text?.size ?? size}>
        {text?.text}
      </span>
    ),
  }),
);

const managers: IStakeEarnDetail['managers'] = {
  items: [
    {
      title: { text: 'Curator' },
      description: { text: 'Gauntlet' },
      logoURI: 'https://example.com/gauntlet.png',
    },
    { title: { text: 'Owner' }, description: { text: ' ' }, logoURI: '' },
  ],
};
const providerDetail = {
  name: 'Morpho',
  logoURI: 'https://example.com/morpho.png',
};

describe('buildVaultFacts', () => {
  it('names the protocol, then the vault managers, and drops empty ones', () => {
    expect(
      buildVaultFacts({ providerDetail, managers, protocolLabel: 'Protocol' }),
    ).toEqual([
      {
        key: 'protocol',
        title: { text: 'Protocol' },
        value: { text: 'Morpho' },
        logoURI: 'https://example.com/morpho.png',
        isProtocol: true,
      },
      {
        key: 'manager-0',
        title: { text: 'Curator' },
        value: { text: 'Gauntlet' },
        logoURI: 'https://example.com/gauntlet.png',
      },
    ]);
  });

  // QA 059, 063: "ether.fi" stood beside "ether.fi Management"
  it('leaves out a manager that is the protocol itself, however its name is written', () => {
    const facts = buildVaultFacts({
      providerDetail: { name: 'ether.fi', logoURI: '' },
      managers: {
        items: [
          {
            title: { text: 'EtherFi' },
            description: { text: 'Management' },
            logoURI: '',
          },
          {
            title: { text: 'Curator' },
            description: { text: 'Ether.Fi' },
            logoURI: '',
          },
          {
            title: { text: 'Curator' },
            description: { text: 'Gauntlet' },
            logoURI: '',
          },
        ],
      },
      protocolLabel: 'Protocol',
    });
    expect(facts.map((fact) => fact.value.text)).toEqual([
      'ether.fi',
      'Gauntlet',
    ]);
  });

  it('uses the server facts alone when it sends them (B10)', () => {
    expect(
      buildVaultFacts({
        facts: [
          {
            key: 'protocol',
            title: { text: 'Protocol' },
            value: { text: 'Spark' },
          },
          { key: 'backing', title: { text: '' }, value: { text: 'USDS' } },
          {
            key: 'withdraw',
            title: { text: 'Withdraw' },
            value: { text: '' },
          },
        ],
        providerDetail,
        managers,
        protocolLabel: 'Protocol',
      }),
    ).toEqual([
      {
        key: 'protocol',
        title: { text: 'Protocol' },
        value: { text: 'Spark' },
      },
      { key: 'backing', title: undefined, value: { text: 'USDS' } },
    ]);
  });

  it('has nothing to show without a provider, managers or facts', () => {
    expect(buildVaultFacts({ protocolLabel: 'Protocol' })).toEqual([]);
  });
});

// VAULT-06: the facts under the vault name, pills on the desktop design and a
// strip of at most three cells on the phone layout
describe('VaultFactsRow', () => {
  const facts = buildVaultFacts({
    providerDetail,
    managers: {
      items: [
        {
          title: { text: 'Curator' },
          description: { text: 'Gauntlet' },
          logoURI: 'https://example.com/gauntlet.png',
        },
        {
          title: { text: 'Collateral' },
          description: { text: 'cbBTC', color: '$textSuccess' },
          logoURI: '',
        },
        {
          title: { text: 'Guardian' },
          description: { text: 'Morpho DAO' },
          logoURI: '',
        },
      ],
    },
    protocolLabel: 'Protocol',
  });

  it('renders nothing without facts', () => {
    const { container } = render(<VaultFactsRow facts={[]} layout="pills" />);
    expect(container.firstChild).toBeNull();
  });

  it('draws the protocol pill by name alone and the rest with their role', () => {
    render(<VaultFactsRow facts={facts} layout="pills" />);
    const pills = screen.getAllByTestId('earn-vault-fact');
    expect(pills.map((pill) => pill.textContent)).toEqual([
      'Morpho',
      'CuratorGauntlet',
      'CollateralcbBTC',
      'GuardianMorpho DAO',
    ]);
    expect(
      screen
        .getAllByTestId('fact-logo')
        .map((logo) => logo.getAttribute('src')),
    ).toEqual([
      'https://example.com/morpho.png',
      'https://example.com/gauntlet.png',
    ]);
    // The row's sizes, the server's color
    expect(screen.getByText('Curator').dataset.color).toBe('$textSubdued');
    expect(screen.getByText('cbBTC').dataset.color).toBe('$textSuccess');
    expect(screen.getByText('cbBTC').dataset.size).toBe('$bodyMdMedium');
  });

  it('shows the first three facts, labelled, in a horizontal strip', () => {
    render(<VaultFactsRow facts={facts} layout="strip" />);
    expect(screen.getByTestId('earn-vault-facts').dataset.horizontal).toBe(
      'yes',
    );
    expect(
      screen.getAllByTestId('earn-vault-fact').map((cell) => cell.textContent),
    ).toEqual(['ProtocolMorpho', 'CuratorGauntlet', 'CollateralcbBTC']);
    expect(screen.queryByText('Morpho DAO')).toBeNull();
  });
});

// P217: the Collateral fact lists the coins borrowers put up and each one's
// share of the lent asset; pointing at the pill (D) or tapping the cell (P)
describe('Collateral split (P217)', () => {
  const collateral = {
    key: 'collateral',
    title: { text: 'Collateral' },
    value: { text: '3 assets' },
    items: [
      {
        title: { text: 'wstETH' },
        logoURI: 'https://example.com/wsteth.png',
        share: '61.4',
      },
      { title: { text: 'cbBTC' }, share: '38.2' },
      { title: { text: 'LINK' }, share: '0.4' },
      { title: { text: ' ' }, share: '10' },
    ],
  };

  it('keeps the parts that name something, and no parts key without any', () => {
    const [fact, plain] = buildVaultFacts({
      facts: [
        collateral,
        {
          key: 'protocol',
          title: { text: 'Protocol' },
          value: { text: 'Morpho' },
        },
      ],
      protocolLabel: 'Protocol',
    });
    expect(fact.items?.map((item) => item.title.text)).toEqual([
      'wstETH',
      'cbBTC',
      'LINK',
    ]);
    expect(plain).not.toHaveProperty('items');
  });

  it('writes shares in whole percents, under 1% as <1%', () => {
    expect(formatFactShare('61.4')).toBe('61%');
    expect(formatFactShare('0.4')).toBe('<1%');
    expect(formatFactShare('99.6')).toBe('99%');
    expect(formatFactShare('100')).toBe('100%');
    expect(formatFactShare('0')).toBeUndefined();
    expect(formatFactShare('n/a')).toBeUndefined();
    expect(formatFactShare(undefined)).toBeUndefined();
  });

  it('lists the parts from the desktop pill', () => {
    const facts = buildVaultFacts({
      facts: [collateral],
      protocolLabel: 'Protocol',
    });
    render(<VaultFactsRow facts={facts} layout="pills" />);
    const list = screen.getByTestId('earn-vault-fact-split');
    expect(list.textContent).toContain('wstETH');
    expect(list.textContent).toContain('61%');
    expect(list.textContent).toContain('<1%');
    expect(screen.getByTestId('fact-tooltip')).toBeTruthy();
  });

  it('opens the parts in a sheet titled by the fact from the phone strip', () => {
    const facts = buildVaultFacts({
      facts: [collateral],
      protocolLabel: 'Protocol',
    });
    render(<VaultFactsRow facts={facts} layout="strip" />);
    expect(screen.getByTestId('fact-popover').getAttribute('data-title')).toBe(
      'Collateral',
    );
    expect(screen.getByTestId('earn-vault-fact-split').textContent).toContain(
      'cbBTC',
    );
  });
});
