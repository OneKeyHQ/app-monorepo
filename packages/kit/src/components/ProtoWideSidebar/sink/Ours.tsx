// PROTO(wide-sidebar) — our own components, from parts.tsx and the browser's strip, with nothing behind them.
import { useMemo, useState } from 'react';

import { useIntl } from 'react-intl';

import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type { IWebTab } from '@onekeyhq/shared/types/discovery';

import { Glyph } from '../Glyph';
import { openMenu } from '../Menu';
import {
  Address,
  Chip,
  ChipAccount,
  ChipName,
  ChipNetwork,
  ChipStack,
  Count,
  Risk,
  Row,
  StartBar,
  Tool,
  Who,
} from '../parts';
import { SiteLight } from '../SiteLight';
import { TabStrip } from '../TabStrip';
import { WhoAvatar } from '../WhoAvatar';

import { Cell, Line, Part, States } from './cell';

import type { ITabs } from '../Tabs';

const { eth, sol, btc } = getNetworkIdsMap();
const pictureOf = (id: string) =>
  ({ indexedAccount: { idHash: id } }) as Pick<
    Parameters<typeof ChipAccount>[0],
    'indexedAccount'
  >;
const ONE = pictureOf('onekey-one');
const TWO = pictureOf('onekey-two');
const LONG_NAME = 'Long-term savings, do not touch';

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
  tiles: TABS.filter((tab) => tab.isPinned).map((tab) => tab.id),
  open: TABS.filter((tab) => !tab.isPinned).map((tab) => tab.id),
};
const START = 'start';

// The very strip, on tabs of its own.
function Strip() {
  const [model, setModel] = useState(MODEL);
  const [names, setNames] = useState<Record<string, string>>({});
  const [active, setActive] = useState(MODEL.open[0]);
  const [renaming, setRenaming] = useState<string>();
  const byId = useMemo(
    () =>
      new Map(
        TABS.map((tab) => [tab.id, { ...tab, customTitle: names[tab.id] }]),
      ),
    [names],
  );
  const close = (id: string) => {
    const keep = (ids: string[]) => ids.filter((item) => item !== id);
    setModel((last) => ({ tiles: keep(last.tiles), open: keep(last.open) }));
    if (active === id) setActive(START);
  };
  const tabs = {
    all: [...byId.values()],
    model,
    commit: setModel,
    count: model.tiles.length + model.open.length,
    byId,
    activeTabId: active,
    renaming,
    setRenaming,
    finishRename: (title?: string) => {
      if (title && renaming) {
        setNames((last) => ({ ...last, [renaming]: title }));
      }
      setRenaming(undefined);
    },
    openTab: setActive,
    closeTab: close,
    showMenu: (event: Parameters<ITabs['showMenu']>[0], tab: IWebTab) =>
      openMenu(event, [
        {
          items: [
            {
              label: 'Rename',
              icon: 'EditOutline',
              onPress: () => setRenaming(tab.id),
            },
            {
              label: 'Close',
              icon: 'CrossedSmallOutline',
              onPress: () => close(tab.id),
            },
          ],
        },
      ]),
  } as unknown as ITabs;
  return (
    <TabStrip
      tabs={tabs}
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

const SAFE = <Risk glyph="shield" tone="success" aria-label="Verified site" />;
const LIDO = { host: 'lido.fi', url: 'https://lido.fi' };

function Addresses() {
  const intl = useIntl();
  return (
    <>
      <div className="sk-field">
        <Address {...LIDO} risk={SAFE}>
          <div className="ws-seen-group">
            <Chip>
              <ChipNetwork id={eth} name="Ethereum" />
            </Chip>
            <Chip>
              <ChipAccount {...ONE} name="Account #1" />
            </Chip>
          </div>
        </Address>
      </div>
      <div className="sk-field">
        <Address
          host="jup.ag"
          url="https://jup.ag"
          risk={<Risk glyph="info" aria-label="Unknown site" />}
        >
          <div className="ws-seen-group">
            <Chip>
              <ChipStack ids={[eth, sol, btc]} />
              <ChipName>2 accounts</ChipName>
            </Chip>
          </div>
        </Address>
      </div>
      <div className="sk-field">
        <Address
          host="lido-claim.app"
          url="https://lido-claim.app"
          risk={
            <Risk
              glyph="warning"
              tone="caution"
              word={intl.formatMessage({
                id: ETranslations.dapp_connect_suspected_malicious_behavior,
              })}
            />
          }
        />
      </div>
      <div className="sk-field">
        <Address
          host="1ido.fi"
          url="https://1ido.fi"
          risk={
            <Risk
              glyph="warning"
              tone="critical"
              word={intl.formatMessage({
                id: ETranslations.dapp_connect_malicious_site_warning,
              })}
            />
          }
        />
      </div>
      <div className="sk-field">
        <Address
          {...LIDO}
          risk={SAFE}
          loading={<SiteLight load={{ run: 1, at: 0.45 }} />}
        />
      </div>
    </>
  );
}

export const Ours = () => (
  <Part id="sk-ours" title="Our own">
    <div className="sk-grid">
      <Cell name="Row" wide own>
        <States
          without={['Disabled']}
          rows={[
            {
              name: 'page',
              draw: (held) => (
                <div className="sk-side">
                  <Row label="Wallet" glyph="wallet" {...held} />
                </div>
              ),
            },
            {
              name: 'selected',
              draw: (held) => (
                <div className="sk-side">
                  <Row label="Market" glyph="market" active {...held} />
                </div>
              ),
            },
            {
              name: 'icon only',
              draw: (held) => (
                <Row label="Referral" glyph="gift" iconOnly {...held} />
              ),
            },
          ]}
        />
      </Cell>
      <Cell name="Account" wide own>
        <States
          without={['Disabled']}
          rows={[
            {
              name: 'account',
              draw: (held) => (
                <div className="sk-side">
                  <Who
                    name="Account #1"
                    walletName="Wallet 1"
                    picture={
                      <WhoAvatar size="small" borderRadius="$1" {...ONE} />
                    }
                    {...held}
                  />
                </div>
              ),
            },
            {
              name: 'long names',
              draw: (held) => (
                <div className="sk-side">
                  <Who
                    name={LONG_NAME}
                    walletName="OneKey Pro, the one in the office drawer"
                    picture={
                      <WhoAvatar size="small" borderRadius="$1" {...TWO} />
                    }
                    {...held}
                  />
                </div>
              ),
            },
          ]}
        />
      </Cell>
      <Cell name="Bar button" wide own>
        <div className="ws-bar" style={{ padding: 0, height: 'auto' }}>
          <States
            rows={[
              {
                name: 'button',
                draw: (held) => (
                  <Tool glyph="history" label="History" {...held} />
                ),
              },
              {
                name: 'its panel open',
                draw: (held) => (
                  <div className="ws-page-tools">
                    <Tool
                      glyph="panel"
                      label="Hide swap panel"
                      aria-expanded
                      {...held}
                    />
                  </div>
                ),
              },
              {
                name: 'on',
                draw: (held) => (
                  <Tool
                    glyph="translate"
                    label="Translate"
                    data-on=""
                    {...held}
                  />
                ),
              },
            ]}
          />
        </div>
      </Cell>
      <Cell name="Count" wide own>
        <Line>
          {[undefined, 1, 12, 120].map((value) => (
            <span key={value ?? 'dot'} className="ws-tool">
              <Glyph name="bell" />
              <Count value={value} />
            </span>
          ))}
        </Line>
      </Cell>
      <Cell name="In the address: network and account" wide own>
        <States
          rows={[
            {
              name: 'network',
              draw: (held) => (
                <Chip {...held}>
                  <ChipNetwork id={eth} name="Ethereum" />
                </Chip>
              ),
            },
          ]}
        />
        <Line>
          <Chip data-open="">
            <ChipAccount {...ONE} name="Account #1" />
          </Chip>
          <Chip>
            <ChipAccount {...TWO} name="Account #1" walletName="Wallet 2" />
          </Chip>
          <Chip>
            <ChipStack ids={[eth, sol]} />
          </Chip>
        </Line>
      </Cell>
      <Cell name="Browser tabs" wide own>
        <Strip />
      </Cell>
      <Cell name="Address" wide own>
        <Addresses />
        <div className="ws-bar st-address" style={{ padding: 0 }}>
          <StartBar label="Search dApps or enter URL" onAsk={() => undefined}>
            <Tool glyph="history" label="History" />
          </StartBar>
        </div>
      </Cell>
    </div>
  </Part>
);
