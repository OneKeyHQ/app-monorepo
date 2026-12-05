/** @jest-environment jsdom */

import { render } from '@testing-library/react';

import type { IDBWallet } from '@onekeyhq/kit-bg/src/dbs/local/types';

import { WalletAvatarBase } from './WalletAvatar';

jest.mock('@onekeyhq/components', () => {
  const Container = ({ children }: { children?: React.ReactNode }) => (
    <div>{children}</div>
  );
  const Image = () => <img alt="" />;
  Image.Fallback = Container;
  return {
    Icon: ({
      name,
      size,
      width,
      height,
    }: {
      name: string;
      size?: string | number;
      width?: string | number;
      height?: string | number;
    }) => (
      <span
        data-icon={name}
        data-size={size}
        data-width={width}
        data-height={height}
      />
    ),
    Image,
    SizableText: Container,
    Stack: Container,
  };
});

jest.mock('../NetworkAvatar', () => ({ NetworkAvatar: () => null }));

const hiddenWallet = {
  id: 'hw-test',
  passphraseState: 'hidden',
  avatarInfo: { img: 'bear' },
} as unknown as IDBWallet;

function renderLockIcon(size?: number | '$10' | '$8') {
  const { container } = render(
    <WalletAvatarBase wallet={hiddenWallet} size={size} />,
  );
  return container.querySelector('[data-icon="LockSolid"]');
}

describe('WalletAvatarBase hidden wallet', () => {
  // `Icon` ignores a numeric `size` and draws 24px, so the lock takes the
  // avatar size as width and height.
  it('draws the lock at a numeric avatar size', () => {
    const icon = renderLockIcon(44);

    expect(icon?.getAttribute('data-width')).toBe('44');
    expect(icon?.getAttribute('data-height')).toBe('44');
    expect(icon?.hasAttribute('data-size')).toBe(false);
  });

  it('keeps token sizes and the $10 default', () => {
    expect(renderLockIcon('$8')?.getAttribute('data-width')).toBe('$8');
    expect(renderLockIcon()?.getAttribute('data-height')).toBe('$10');
  });
});
