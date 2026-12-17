/** @jest-environment jsdom */

import { cleanup, render } from '@testing-library/react';

import { HostDocumentProvider } from '@onekeyhq/shared/src/hostDocument';

import { HostedOverlayView } from './HostedOverlayView';

const mockOverlayView = jest.fn<null, [Record<string, unknown>]>(() => null);

jest.mock('@onekeyfe/react-native-native-overlay', () => ({
  OverlayView: (props: Record<string, unknown>) => mockOverlayView(props),
}));

describe('HostedOverlayView', () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(cleanup);

  it('shows in the app document like any overlay', () => {
    render(<HostedOverlayView visible level="modal" />);
    expect(mockOverlayView).toHaveBeenCalledWith({
      visible: true,
      level: 'modal',
    });
  });

  it('shows in the document its part of the app renders into', () => {
    const hostDocument = document.implementation.createHTMLDocument('');
    render(
      <HostDocumentProvider value={hostDocument}>
        <HostedOverlayView visible level="modal" />
      </HostDocumentProvider>,
    );
    expect(mockOverlayView).toHaveBeenCalledWith({
      visible: true,
      level: 'modal',
      hostDocument,
    });
  });
});
