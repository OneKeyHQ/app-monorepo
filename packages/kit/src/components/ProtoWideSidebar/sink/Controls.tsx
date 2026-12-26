// PROTO(wide-sidebar) — shadcn's components that are pressed, typed in or read, as they are in components/src/desktop/ui.
/* oxlint-disable onekey/require-testid -- a prototype: test ids come with the real code that replaces it. */
import { useState } from 'react';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from '@onekeyhq/components/src/desktop/ui/avatar';
import { Badge } from '@onekeyhq/components/src/desktop/ui/badge';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import { Input } from '@onekeyhq/components/src/desktop/ui/input';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from '@onekeyhq/components/src/desktop/ui/input-group';
import { Kbd, KbdGroup } from '@onekeyhq/components/src/desktop/ui/kbd';
import { Separator } from '@onekeyhq/components/src/desktop/ui/separator';
import { Skeleton } from '@onekeyhq/components/src/desktop/ui/skeleton';
import { Spinner } from '@onekeyhq/components/src/desktop/ui/spinner';
import {
  Tabs,
  TabsList,
  TabsTrigger,
} from '@onekeyhq/components/src/desktop/ui/tabs';
import { Textarea } from '@onekeyhq/components/src/desktop/ui/textarea';
import { Toggle } from '@onekeyhq/components/src/desktop/ui/toggle';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@onekeyhq/components/src/desktop/ui/toggle-group';
import { getNetworkIdsMap } from '@onekeyhq/shared/src/config/networkIds';
import networkUtils from '@onekeyhq/shared/src/utils/networkUtils';

import { Cell, Line, Note, Part, States } from './cell';

const BUTTONS = [
  { variant: 'default', says: 'Send' },
  { variant: 'secondary', says: 'Receive' },
  { variant: 'outline', says: 'Disconnect' },
  { variant: 'ghost', says: 'Cancel' },
  { variant: 'destructive', says: 'Remove wallet' },
  { variant: 'link', says: 'View in explorer' },
] as const;
const SIZES = ['xs', 'sm', 'default', 'lg'] as const;
const ICON_SIZES = ['icon-xs', 'icon-sm', 'icon', 'icon-lg'] as const;
const BADGES = [
  { variant: 'default', says: 'Prime' },
  { variant: 'secondary', says: '10x' },
  { variant: 'outline', says: 'Testnet' },
  { variant: 'destructive', says: 'Malicious' },
  { variant: 'ghost', says: 'Watch-only' },
  { variant: 'link', says: 'Learn more' },
] as const;
const KINDS = ['All', 'Tokens', 'Stocks', 'dApps'];

const { eth, sol, btc } = getNetworkIdsMap();
export const logoOf = (id: string) =>
  networkUtils.getLocalNetworkInfo(id)?.logoURI;

function Choices({ variant }: { variant: 'default' | 'outline' }) {
  const [chosen, setChosen] = useState(['All']);
  return (
    <ToggleGroup
      variant={variant}
      spacing={variant === 'outline' ? 0 : 1}
      value={chosen}
      onValueChange={(next) => next.length && setChosen(next)}
    >
      {KINDS.map((kind) => (
        <ToggleGroupItem key={kind} value={kind}>
          {kind}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export const Controls = () => (
  <Part id="sk-shadcn" title="shadcn: controls">
    <div className="sk-grid">
      <Cell name="Button" wide>
        <States
          rows={BUTTONS.map(({ variant, says }) => ({
            name: variant,
            draw: (held) => (
              <Button variant={variant} {...held}>
                {says}
              </Button>
            ),
          }))}
        />
      </Cell>
      <Cell name="Button, sizes">
        <Line>
          {SIZES.map((size) => (
            <Button key={size} variant="secondary" size={size}>
              Receive
            </Button>
          ))}
        </Line>
        <Line>
          {SIZES.map((size) => (
            <Button key={size} variant="outline" size={size}>
              <Glyph name="plus" />
              Add wallet
            </Button>
          ))}
        </Line>
        <Line>
          {ICON_SIZES.map((size) => (
            <Button key={size} variant="outline" size={size} aria-label="Copy">
              <Glyph name="copy" />
            </Button>
          ))}
        </Line>
      </Cell>
      <Cell name="Button, open">
        <Line>
          <Button variant="outline">
            Ethereum
            <Glyph name="chevronDown" />
          </Button>
          <Button variant="outline" aria-expanded>
            Ethereum
            <Glyph name="chevronDown" />
          </Button>
        </Line>
      </Cell>
      <Cell name="Toggle" wide>
        <States
          rows={[
            {
              name: 'off',
              draw: (held) => <Toggle {...held}>Trending</Toggle>,
            },
            {
              name: 'on',
              draw: (held) => (
                <Toggle defaultPressed {...held}>
                  Trending
                </Toggle>
              ),
            },
            {
              name: 'outline, on',
              draw: (held) => (
                <Toggle variant="outline" defaultPressed {...held}>
                  Trending
                </Toggle>
              ),
            },
          ]}
        />
      </Cell>
      <Cell name="Toggle group">
        <Choices variant="default" />
        <Choices variant="outline" />
      </Cell>
      <Cell name="Tabs">
        {(['default', 'line'] as const).map((variant) => (
          <Tabs key={variant} defaultValue="swap">
            <TabsList variant={variant}>
              <TabsTrigger value="swap">Swap</TabsTrigger>
              <TabsTrigger value="limit">Limit</TabsTrigger>
              <TabsTrigger value="stocks">Stocks</TabsTrigger>
              <TabsTrigger value="twap" disabled>
                TWAP
              </TabsTrigger>
            </TabsList>
          </Tabs>
        ))}
      </Cell>
      <Cell name="Input">
        <Input placeholder="Account name" aria-label="Account name" />
        <Input defaultValue="Savings" aria-label="Name, filled" />
        <Input
          defaultValue="Savings"
          aria-label="Name, focused"
          data-is="focus"
        />
        <Input
          defaultValue="0x71C7656EC7ab88b098defB751B7401B5f6d89"
          aria-label="Address, invalid"
          aria-invalid
        />
        <Input defaultValue="Savings" aria-label="Name, disabled" disabled />
      </Cell>
      <Cell name="Input group">
        <InputGroup>
          <InputGroupAddon>
            <Glyph name="search" />
          </InputGroupAddon>
          <InputGroupInput placeholder="Search tokens" aria-label="Search" />
          <InputGroupAddon align="inline-end">
            <KbdGroup>
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </KbdGroup>
          </InputGroupAddon>
        </InputGroup>
        <InputGroup>
          <InputGroupInput
            placeholder="Address or domain"
            aria-label="Recipient"
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton>Paste</InputGroupButton>
            <InputGroupButton size="icon-xs" aria-label="Address book">
              <Glyph name="book" />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        <InputGroup>
          <InputGroupInput
            defaultValue="125.5"
            aria-label="Amount, invalid"
            aria-invalid
          />
          <InputGroupAddon align="inline-end">
            <InputGroupText>ETH</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
      </Cell>
      <Cell name="Textarea">
        <Textarea placeholder="Message to sign" aria-label="Message" />
        <Textarea
          defaultValue="Not a valid message"
          aria-label="Message, invalid"
          aria-invalid
        />
      </Cell>
      <Cell name="Side by side">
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
      </Cell>
      <Cell name="Badge">
        <Line>
          {BADGES.map(({ variant, says }) => (
            <Badge key={variant} variant={variant}>
              {says}
            </Badge>
          ))}
        </Line>
      </Cell>
      <Cell name="Keys">
        <Line>
          <Kbd>Esc</Kbd>
          <KbdGroup>
            <Kbd>⌃</Kbd>
            <Kbd>⌘</Kbd>
            <Kbd>S</Kbd>
          </KbdGroup>
        </Line>
      </Cell>
      <Cell name="Avatar">
        <Line>
          {(['sm', 'default', 'lg'] as const).map((size) => (
            <Avatar key={size} size={size}>
              <AvatarImage src={logoOf(eth)} alt="" />
              <AvatarFallback>E</AvatarFallback>
              <AvatarBadge />
            </Avatar>
          ))}
          {(['sm', 'default', 'lg'] as const).map((size) => (
            <Avatar key={size} size={size}>
              <AvatarFallback>U</AvatarFallback>
            </Avatar>
          ))}
          <AvatarGroup>
            {[eth, sol, btc].map((id) => (
              <Avatar key={id}>
                <AvatarImage src={logoOf(id)} alt="" />
              </Avatar>
            ))}
            <AvatarGroupCount>+4</AvatarGroupCount>
          </AvatarGroup>
        </Line>
      </Cell>
      <Cell name="Spinner">
        <Line>
          <Spinner className="tw:size-3" />
          <Spinner />
          <Spinner className="tw:size-6" />
          <Button disabled>
            <Spinner data-icon="inline-start" />
            Send
          </Button>
          <Button variant="outline" size="icon" disabled aria-label="Refresh">
            <Spinner />
          </Button>
        </Line>
      </Cell>
      <Cell name="Skeleton">
        <Line>
          <Skeleton className="tw:size-8" />
          <Skeleton className="tw:h-3.5 tw:w-40" />
        </Line>
      </Cell>
      <Cell name="Separator">
        <Note>Ethereum</Note>
        <Separator />
        <Note>Solana</Note>
      </Cell>
    </div>
  </Part>
);
