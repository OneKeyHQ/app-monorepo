/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { useIntl } from 'react-intl';

import { Tool } from '@onekeyhq/components/src/desktop/parts';
import {
  Address,
  Chip,
  ChipAccount,
  ChipName,
  ChipNetwork,
  ChipStack,
  Risk,
  StartBar,
} from '@onekeyhq/kit/src/views/Discovery/desktop/parts';
import { SiteLight } from '@onekeyhq/kit/src/views/Discovery/desktop/SiteLight';
import { ETranslations } from '@onekeyhq/shared/src/locale';

import { ONE, btc, eth, sol } from '../stage/samples';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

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

const meta = {
  title: 'Browser/Address',
  component: Address,
  parameters: { own: true, wide: true },
} satisfies Meta<typeof Address>;
export default meta;

export const Kinds: StoryObj = {
  tags: ['!manifest'],
  render: () => <Addresses />,
};

export const StartTab: StoryObj = {
  render: () => (
    <div className="ws-bar st-address" style={{ padding: 0 }}>
      <StartBar label="Search dApps or enter URL" onAsk={() => undefined}>
        <Tool glyph="history" label="History" />
      </StartBar>
    </div>
  ),
};
