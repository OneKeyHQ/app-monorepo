// PROTO(wide-sidebar) — how the Perps page is divided, drawn with lines alone (12-23). Its parts, their order and their
// heights are the app's own (PerpDesktopLayout, PERP_LAYOUT_CONFIG); the right column is the 360 every page's is, where
// the app's is 320 today. Each part has its name and nothing else.
import { SizableText } from '@onekeyhq/components';

const Name = ({ children }: { children: string }) => (
  <SizableText size="$bodySm" color="$textDisabled" userSelect="none">
    {children}
  </SizableText>
);

export function PerpLines() {
  return (
    <>
      <div className="ws-scroll">
        <div className="ws-perp">
          <div data-part="ticker">
            <Name>Ticker</Name>
          </div>
          <div data-part="chart">
            <div>
              <Name>Chart tabs</Name>
            </div>
            <Name>Chart</Name>
          </div>
          <div data-part="book">
            <div>
              <Name>Order book</Name>
            </div>
          </div>
          <div data-part="trade">
            <Name>Trade</Name>
          </div>
          <div data-part="orders">
            <div>
              <Name>Order tabs</Name>
            </div>
            <Name>Positions, orders and history</Name>
          </div>
          <div data-part="account">
            <Name>Account</Name>
          </div>
        </div>
      </div>
      <div className="ws-perp-end" data-part="trade">
        <Name>Trade</Name>
      </div>
      <div className="ws-perp-end">
        <Name>Status bar</Name>
      </div>
    </>
  );
}
