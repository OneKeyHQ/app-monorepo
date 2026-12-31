/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from '@onekeyhq/components/src/desktop/ui/avatar';
import { Badge } from '@onekeyhq/components/src/desktop/ui/badge';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { Input } from '@onekeyhq/components/src/desktop/ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@onekeyhq/components/src/desktop/ui/input-group';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@onekeyhq/components/src/desktop/ui/table';
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from '@onekeyhq/components/src/desktop/ui/tabs';
import { Toggle } from '@onekeyhq/components/src/desktop/ui/toggle';
import {
  Change,
  Num,
} from '@onekeyhq/kit/src/views/UniversalSearch/desktop/figures';

import { Line } from '../stage/cell';
import { btc, eth, logoOf, sol } from '../stage/samples';

import { SwapForm } from './SwapForm';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const TOKENS = [
  { id: btc, name: 'Bitcoin', price: 97_214.5, change: 1.24, value: 4860.72 },
  {
    id: eth,
    name: 'Ethereum',
    price: 3284.36,
    change: 2.41,
    value: 1642.18,
    mark: 'Staked',
  },
  { id: sol, name: 'Solana', price: 187.02, change: -1.08, value: 93.51 },
  { id: '', name: 'Pepe', price: 0.000_012_41, change: 0, value: 0.62 },
];
const DOLLARS = { currency: '$' };
const RIGHT = 'tw:text-right tw:tabular-nums';

const Tokens = () => (
  <div data-ws-reset="">
    <div className="sk-line sk-ends">
      <Tabs defaultValue="tokens">
        <TabsList>
          <TabsTrigger value="tokens">Tokens</TabsTrigger>
          <TabsTrigger value="defi">DeFi</TabsTrigger>
          <TabsTrigger value="nft">NFT</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="sk-line">
        <InputGroup className="tw:w-44">
          <InputGroupAddon>
            <Glyph name="search" />
          </InputGroupAddon>
          <InputGroupInput placeholder="Search tokens" aria-label="Search" />
        </InputGroup>
        <Button variant="outline">
          All networks
          <Glyph name="chevronDown" />
        </Button>
      </div>
    </div>
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Token</TableHead>
          <TableHead className={RIGHT}>Price</TableHead>
          <TableHead className={RIGHT}>24h</TableHead>
          <TableHead className={RIGHT}>Value</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {TOKENS.map(({ id, name, price, change, value, mark }) => (
          <TableRow key={name}>
            <TableCell>
              <div className="sk-line">
                <Avatar size="sm">
                  <AvatarImage src={id ? logoOf(id) : undefined} alt="" />
                  <AvatarFallback>{name.slice(0, 1)}</AvatarFallback>
                </Avatar>
                {name}
                {mark ? <Badge variant="secondary">{mark}</Badge> : null}
              </div>
            </TableCell>
            <TableCell className={RIGHT}>
              <Num value={price} formatter="price" formatterOptions={DOLLARS} />
            </TableCell>
            <TableCell className={RIGHT}>
              <Change value={change} />
            </TableCell>
            <TableCell className={RIGHT}>
              <Num value={value} formatter="value" formatterOptions={DOLLARS} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </div>
);

const meta = { title: 'Together', tags: ['!manifest'] } satisfies Meta;
export default meta;

// Heights, corners and text sizes beside each other.
export const SideBySide: StoryObj = {
  tags: ['!manifest'],
  render: () => (
    <>
      <Line>
        <Tabs defaultValue="swap">
          <TabsList>
            <TabsTrigger value="swap">Swap</TabsTrigger>
            <TabsTrigger value="limit">Limit</TabsTrigger>
          </TabsList>
        </Tabs>
        <Button variant="outline">History</Button>
        <Toggle variant="outline" aria-label="Favorite">
          <Glyph name="star" />
        </Toggle>
      </Line>
      <Line>
        <Input
          className="tw:w-44"
          placeholder="Account name"
          aria-label="Account name"
        />
        <Button>Save</Button>
      </Line>
    </>
  ),
};

// As a page would have them. No proposal for a page.
export const Screen: StoryObj = {
  parameters: { wide: true },
  render: () => (
    <div className="sk-screen">
      <Tokens />
      <SwapForm />
    </div>
  ),
};
