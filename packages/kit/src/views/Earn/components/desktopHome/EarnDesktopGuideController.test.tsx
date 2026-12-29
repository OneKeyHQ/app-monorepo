/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { fireEvent, render, screen } from '@testing-library/react';

import { EarnDesktopGuideController } from './EarnDesktopGuideController';

import type { IEarnGuideHome } from './useEarnGuideHome';

jest.mock('@onekeyhq/components', () => ({
  Stack: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
jest.mock('./EarnDesktopGuidePortal', () => ({
  EarnDesktopGuidePortal: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('../phoneGuide/EarnPhoneGuideBar', () => ({
  EarnPhoneGuideBar: ({
    done,
    total,
    onPress,
    onHide,
  }: {
    done: number;
    total: number;
    onPress: () => void;
    onHide: () => void;
  }) => (
    <div>
      <button type="button" onClick={onPress}>
        {`open ${done}/${total}`}
      </button>
      <button type="button" onClick={onHide}>
        hide
      </button>
    </div>
  ),
}));

const home = (patch: Partial<IEarnGuideHome> = {}): IEarnGuideHome => ({
  onEarn: jest.fn(),
  onConnectWallet: jest.fn(),
  onFold: jest.fn(),
  onOpenStep: jest.fn(),
  onHide: jest.fn(),
  ...patch,
});

it('shows no pill while the entry card shows, or while a window shows a step card', () => {
  const { container } = render(
    <EarnDesktopGuideController guide={home({ entry: 'wallet' })} />,
  );
  expect(container.innerHTML).toBe('');
});

it('shows the folded guide as the pill, which opens the current step and hides (D125, D126)', () => {
  const onOpenStep = jest.fn();
  const onHide = jest.fn();
  render(
    <EarnDesktopGuideController
      guide={home({ bar: { done: 1, total: 3 }, onOpenStep, onHide })}
    />,
  );
  fireEvent.click(screen.getByText('open 1/3'));
  expect(onOpenStep).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('hide'));
  expect(onHide).toHaveBeenCalledTimes(1);
});
