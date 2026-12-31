/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { useMemo, useState } from 'react';

import { TabStrip } from '@onekeyhq/kit/src/views/Discovery/desktop/TabStrip';
import type { IWebTab } from '@onekeyhq/shared/types/discovery';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const TABS = [
  { url: 'https://app.uniswap.org/', title: 'Uniswap Interface', pin: true },
  { url: 'https://app.aave.com/', title: 'Aave', pin: true },
  { url: 'https://lido.fi/', title: 'Lido Liquid Staking' },
  {
    url: 'https://curve.fi/',
    title: 'Curve.fi, an exchange liquidity pool on Ethereum',
  },
  { url: 'https://defillama.com/', title: 'DefiLlama' },
].map(
  ({ url, title, pin }): IWebTab => ({
    id: url,
    url,
    title,
    favicon: `${url}favicon.ico`,
    type: 'normal',
    isPinned: pin,
    isActive: false,
    loading: false,
    canGoBack: false,
  }),
);
const MODEL = {
  pinned: TABS.filter((tab) => tab.isPinned).map((tab) => tab.id),
  open: TABS.filter((tab) => !tab.isPinned).map((tab) => tab.id),
};
const START = 'start';

// The very strip, on tabs of its own.
function Strip() {
  const [model, setModel] = useState(MODEL);
  const [names, setNames] = useState<Record<string, string>>({});
  const [active, setActive] = useState(MODEL.open[0]);
  const byId = useMemo(
    () =>
      new Map(
        TABS.map((tab) => [tab.id, { ...tab, customTitle: names[tab.id] }]),
      ),
    [names],
  );
  const close = (id: string) => {
    const keep = (ids: string[]) => ids.filter((item) => item !== id);
    setModel((last) => ({ pinned: keep(last.pinned), open: keep(last.open) }));
    if (active === id) setActive(START);
  };
  const tabs = {
    byId,
    model,
    commit: setModel,
    openTab: setActive,
    closeTab: close,
    rename: (id: string, title: string) =>
      setNames((last) => ({ ...last, [id]: title })),
  };
  return (
    <TabStrip
      tabs={tabs}
      menuOf={(id, rename) => [
        [{ label: 'Rename', glyph: 'pencil', onPress: rename }],
        [{ label: 'Close', glyph: 'close', onPress: () => close(id) }],
      ]}
      activeId={active === START ? undefined : active}
      onNew={() => setActive(START)}
      start={{
        title: 'Start Tab',
        shown: true,
        open: active === START,
        onOpen: () => setActive(START),
      }}
    />
  );
}

/**
 * The browser's tabs: they can be dragged, renamed by a double click, and closed; those on the
 * left are pinned.
 */
const meta = {
  title: 'Browser/Tab strip',
  component: TabStrip,
  parameters: { own: true, wide: true },
} satisfies Meta<typeof TabStrip>;
export default meta;

export const Example: StoryObj = {
  tags: ['!manifest'],
  render: () => <Strip />,
};
