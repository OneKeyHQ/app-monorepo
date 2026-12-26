// PROTO(wide-sidebar) — a form to see shadcn's controls and a page's main button together. No proposal for Swap, whose panel
// is not designed yet. The box around an amount and a main button of 48 are made here: shadcn has neither.
/* oxlint-disable onekey/require-testid -- a prototype: test ids come with the real code that replaces it. */
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from '@onekeyhq/components/src/desktop/ui/tabs';

const SIDES = [
  { label: 'You pay', amount: '0.5', token: 'ETH', max: true },
  { label: 'You receive', amount: '1,642.18', token: 'USDC', max: false },
];

export function SwapForm() {
  return (
    <div className="ws-sample" data-ws-reset="">
      <Tabs defaultValue="swap">
        <TabsList>
          <TabsTrigger value="swap">Swap</TabsTrigger>
          <TabsTrigger value="limit">Limit</TabsTrigger>
        </TabsList>
      </Tabs>
      {SIDES.map(({ label, amount, token, max }) => (
        <div key={label} className="ws-sample-box">
          <div>
            <span>{label}</span>
            {max ? (
              <Button variant="secondary" size="xs">
                Max
              </Button>
            ) : null}
          </div>
          <div>
            <b>{amount}</b>
            <Button variant="outline">
              {token}
              <Glyph name="chevronDown" />
            </Button>
          </div>
        </div>
      ))}
      <Button className="ws-sample-main">Review swap</Button>
    </div>
  );
}
