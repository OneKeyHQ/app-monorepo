/** @jest-environment jsdom */
import type { ReactNode } from 'react';

import { render, screen } from '@testing-library/react';

import type { IEarnTooltip } from '@onekeyhq/shared/types/staking';

import { EarnTooltip } from './EarnTooltip';

jest.mock('@onekeyhq/components', () => {
  const Box = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    Divider: () => null,
    Icon: () => null,
    IconButton: ({ testID }: { testID?: string }) => (
      <button type="button" aria-label="info" data-testid={testID} />
    ),
    Image: () => null,
    NumberSizeableText: Box,
    Popover: ({
      title,
      renderTrigger,
      renderContent,
    }: {
      title?: string;
      renderTrigger: ReactNode;
      renderContent: ReactNode;
    }) => (
      <div data-testid="popover" data-title={title}>
        {renderTrigger}
        {renderContent}
      </div>
    ),
    SizableText: Box,
    Stack: Box,
    XStack: Box,
    YStack: Box,
    runAfterActionListClose: jest.fn(),
    usePopoverContext: () => ({ closePopover: jest.fn() }),
  };
});
jest.mock('@onekeyhq/kit/src/components/Currency', () => ({
  Currency: () => null,
}));
jest.mock('@onekeyhq/kit/src/components/Token', () => ({ Token: () => null }));
jest.mock('./EarnText', () => ({
  EarnText: ({ text }: { text?: { text?: string } }) => (
    <span>{text?.text}</span>
  ),
}));
jest.mock('./ShareEventsProvider', () => ({
  useShareEvents: () => ({ onHistory: jest.fn() }),
}));

const text = (data: object) => ({ type: 'text', data }) as IEarnTooltip;

// QA 084: "Est. receive (i)" opened an empty window
describe('a tooltip the server sent with nothing in it', () => {
  it('draws no mark', () => {
    const { container } = render(
      <EarnTooltip tooltip={text({ description: { text: '  ' } })} />,
    );
    expect(container.textContent).toBe('');
    expect(screen.queryByTestId('staking-icon-btn')).toBeNull();
  });

  it('leaves a value that is its own trigger as plain text', () => {
    render(
      <EarnTooltip tooltip={text({})} renderTrigger={<span>1.2 USDC</span>} />,
    );
    expect(screen.getByText('1.2 USDC')).toBeTruthy();
    expect(screen.queryByTestId('popover')).toBeNull();
  });

  it('keeps the mark for words, and for rows', () => {
    const { rerender } = render(
      <EarnTooltip tooltip={text({ description: { text: 'After fees' } })} />,
    );
    expect(screen.getByTestId('staking-icon-btn')).toBeTruthy();
    expect(screen.getByText('After fees')).toBeTruthy();
    rerender(
      <EarnTooltip
        tooltip={text({
          items: [{ title: { text: 'Base' }, description: { text: '2%' } }],
        })}
      />,
    );
    expect(screen.getByTestId('staking-icon-btn')).toBeTruthy();
    expect(screen.getByText('Base')).toBeTruthy();
  });

  it('uses title.text as the body when the server sends a text tooltip without description (OK-69015)', () => {
    render(
      <EarnTooltip
        title="Est. receive"
        tooltip={text({
          title: {
            text: 'These tokens represent your assets and earnings.',
          },
        })}
      />,
    );
    expect(screen.getByTestId('staking-icon-btn')).toBeTruthy();
    expect(screen.getByTestId('popover').dataset.title).toBe('Est. receive');
    expect(
      screen.getByText('These tokens represent your assets and earnings.'),
    ).toBeTruthy();
  });
});
