// Wallet's Swap panel is shown and hidden by a button at the right end of the page's bar, and its line runs on up through
// the bar. Its icon is a panel, the pair of the one that hides the sidebar, not what the panel holds; its fill says the
// panel is open. Where the window is too narrow for the panel there is no button.
import type { ReactNode } from 'react';

import { useWindowDimensions } from 'react-native';

import { Tool } from '@onekeyhq/components/src/desktop/parts';
import { InBar } from '@onekeyhq/kit/src/components/DesktopFrame/BarSlot';
import {
  frame,
  useFrame,
} from '@onekeyhq/kit/src/components/DesktopFrame/frame';

import {
  HOME_TRADE_COLUMN_WIDE_FROM,
  HOME_TRADE_COLUMN_WIDE_WIDTH,
  HOME_TRADE_COLUMN_WIDTH,
} from '../types';

// @ts-ignore The explicit extension reaches the shared file instead of this one.
import { HomeTradeDock as SharedDock } from './HomeTradePanel.tsx';

const toggle = () => frame.set({ swapPanel: !frame.get().swapPanel });

function PanelButton({ open }: { open: boolean }) {
  const { width } = useWindowDimensions();
  const panel =
    width >= HOME_TRADE_COLUMN_WIDE_FROM
      ? HOME_TRADE_COLUMN_WIDE_WIDTH
      : HOME_TRADE_COLUMN_WIDTH;
  return (
    <InBar>
      {open ? (
        <span className="ws-panel-edge" style={{ right: panel - 0.5 }} />
      ) : null}
      <Tool
        glyph="panel"
        label={open ? 'Hide swap panel' : 'Show swap panel'}
        data-testid="desktop-swap-panel-toggle"
        aria-expanded={open}
        onClick={toggle}
      />
    </InBar>
  );
}

export function HomeTradeDock({
  children,
  showPanel,
}: {
  children: ReactNode;
  showPanel: boolean;
}) {
  const { swapPanel } = useFrame();
  return (
    <SharedDock showPanel={showPanel && swapPanel}>
      {showPanel ? <PanelButton open={swapPanel} /> : null}
      {children}
    </SharedDock>
  );
}
