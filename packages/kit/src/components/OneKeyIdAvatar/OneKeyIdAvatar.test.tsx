/** @jest-environment jsdom */

import { OneKeyIdAvatar } from '.';

import { render } from '@testing-library/react';

import {
  EOneKeyIdIdentityType,
  EOneKeyIdOAuthProvider,
} from '@onekeyhq/shared/types/prime/primeTypes';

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
    InnerStroke: () => null,
    Stack: Container,
    XStack: Container,
  };
});

jest.mock('@onekeyhq/kit/src/components/OneKeyAuth/useOneKeyAuth', () => ({
  useOneKeyAuth: () => ({
    isLoggedIn: true,
    user: {
      onekeyUserId: 'onekey-user',
      onekeyAccount: {
        identities: [
          {
            identityType: EOneKeyIdIdentityType.OAuth,
            oauthProvider: EOneKeyIdOAuthProvider.Google,
          },
          {
            identityType: EOneKeyIdIdentityType.OAuth,
            oauthProvider: EOneKeyIdOAuthProvider.Apple,
          },
        ],
      },
    },
  }),
}));

jest.mock('./OneKeyIdDefaultAvatar', () => ({
  OneKeyIdDefaultAvatar: () => null,
}));

describe('OneKeyIdAvatar social badge', () => {
  // `Icon` ignores a numeric `size` and draws 24px, so the badge's pixel icon
  // size goes in as width and height.
  it.each([
    ['$20', '16'],
    ['$16', '14'],
    ['$12', '12'],
    ['$10', '10'],
  ] as const)('draws %s avatar provider icons at %spx', (size, pixels) => {
    const { container } = render(<OneKeyIdAvatar size={size} />);
    const icons = container.querySelectorAll('[data-icon]');

    expect(icons).toHaveLength(2);
    icons.forEach((icon) => {
      expect(icon.getAttribute('data-width')).toBe(pixels);
      expect(icon.getAttribute('data-height')).toBe(pixels);
      expect(icon.hasAttribute('data-size')).toBe(false);
    });
  });
});
