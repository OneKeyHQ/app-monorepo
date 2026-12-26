// PROTO(wide-sidebar) — shadcn's components that open or hold others.
/* oxlint-disable onekey/require-testid -- a prototype: test ids come with the real code that replaces it. */
import { useState } from 'react';

import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Keys } from '@onekeyhq/components/src/desktop/tip';
import { Badge } from '@onekeyhq/components/src/desktop/ui/badge';
import { Button } from '@onekeyhq/components/src/desktop/ui/button';
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@onekeyhq/components/src/desktop/ui/command';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@onekeyhq/components/src/desktop/ui/context-menu';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@onekeyhq/components/src/desktop/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@onekeyhq/components/src/desktop/ui/dropdown-menu';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@onekeyhq/components/src/desktop/ui/empty';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from '@onekeyhq/components/src/desktop/ui/item';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@onekeyhq/components/src/desktop/ui/popover';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@onekeyhq/components/src/desktop/ui/table';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@onekeyhq/components/src/desktop/ui/tooltip';

import { Cell, Line, Part } from './cell';

const SIDES = ['top', 'bottom', 'right'] as const;

function Menu() {
  const [hides, setHides] = useState(true);
  const [sort, setSort] = useState('value');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" />}>
        Dropdown menu
      </DropdownMenuTrigger>
      <DropdownMenuContent className="tw:w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Account #1</DropdownMenuLabel>
          <DropdownMenuItem>
            <Glyph name="copy" />
            Copy address
            <DropdownMenuShortcut>⌘C</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem disabled>
            <Glyph name="share" />
            Export account
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Glyph name="switch" />
              Sort by
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={sort} onValueChange={setSort}>
                <DropdownMenuRadioItem value="value">
                  Value
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="name">Name</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuCheckboxItem checked={hides} onCheckedChange={setHides}>
            Hide low-value tokens
          </DropdownMenuCheckboxItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem variant="destructive">
            <Glyph name="close" />
            Remove account
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const RESULTS = [
  { name: 'Wallet', glyph: 'wallet' },
  { name: 'Market', glyph: 'market' },
  { name: 'Browser', glyph: 'browser' },
] as const;
const ITEMS = [
  { variant: 'default', size: 'default' },
  { variant: 'outline', size: 'sm' },
  { variant: 'muted', size: 'xs' },
] as const;

export const Containers = () => (
  <Part id="sk-containers" title="shadcn: what opens and what holds">
    <div className="sk-grid">
      <Cell name="Tooltip">
        <Line>
          {SIDES.map((side) => (
            <Tooltip key={side}>
              <TooltipTrigger render={<Button variant="outline" />}>
                {side}
              </TooltipTrigger>
              <TooltipContent side={side}>
                Hide sidebar
                <Keys keys={['⌃', '⌘', 'S']} />
              </TooltipContent>
            </Tooltip>
          ))}
        </Line>
      </Cell>
      <Cell name="Popover, menus and dialog">
        <Line>
          <Popover>
            <PopoverTrigger render={<Button variant="outline" />}>
              Popover
            </PopoverTrigger>
            <PopoverContent>
              <PopoverHeader>
                <PopoverTitle>lido.fi</PopoverTitle>
                <PopoverDescription>
                  Connected to Account #1 on Ethereum.
                </PopoverDescription>
              </PopoverHeader>
              <Button variant="outline">Disconnect</Button>
            </PopoverContent>
          </Popover>
          <Menu />
          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>
              Dialog
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Remove Account #1?</DialogTitle>
                <DialogDescription>
                  You can add it again from the same wallet.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>
                  Cancel
                </DialogClose>
                <DialogClose render={<Button variant="destructive" />}>
                  Remove
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </Line>
        <ContextMenu>
          <ContextMenuTrigger className="tw:flex tw:h-16 tw:items-center tw:justify-center tw:rounded-lg tw:border tw:border-dashed tw:text-sm tw:text-muted-foreground">
            Right-click here
          </ContextMenuTrigger>
          <ContextMenuContent className="tw:w-52">
            <ContextMenuGroup>
              <ContextMenuItem>
                <Glyph name="pin" />
                Pin
              </ContextMenuItem>
              <ContextMenuItem>
                <Glyph name="pencil" />
                Rename
              </ContextMenuItem>
            </ContextMenuGroup>
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ContextMenuItem variant="destructive">
                <Glyph name="closeAll" />
                Close all
              </ContextMenuItem>
            </ContextMenuGroup>
          </ContextMenuContent>
        </ContextMenu>
      </Cell>
      <Cell name="Command">
        <Command className="tw:h-auto tw:border">
          <CommandInput placeholder="Search" />
          <CommandList>
            <CommandGroup heading="Pages">
              {RESULTS.map(({ name, glyph }, index) => (
                <CommandItem key={name}>
                  <Glyph name={glyph} />
                  {name}
                  <CommandShortcut>⌘{index + 1}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </Cell>
      <Cell name="Item">
        {ITEMS.map(({ variant, size }) => (
          <Item key={variant} variant={variant} size={size}>
            <ItemMedia variant="icon">
              <Glyph name="device" />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>OneKey Pro</ItemTitle>
              <ItemDescription>
                {variant}, {size}
              </ItemDescription>
            </ItemContent>
            <ItemActions>
              <Button variant="outline" size="sm">
                Update
              </Button>
            </ItemActions>
          </Item>
        ))}
      </Cell>
      <Cell name="Table">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Token</TableHead>
              <TableHead className="tw:text-right">Price</TableHead>
              <TableHead className="tw:text-right">Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>
                Ethereum <Badge variant="secondary">Staked</Badge>
              </TableCell>
              <TableCell className="tw:text-right">$3,284.36</TableCell>
              <TableCell className="tw:text-right">$1,642.18</TableCell>
            </TableRow>
            <TableRow data-is="hover">
              <TableCell>Solana</TableCell>
              <TableCell className="tw:text-right">$187.02</TableCell>
              <TableCell className="tw:text-right">$93.51</TableCell>
            </TableRow>
            <TableRow data-state="selected">
              <TableCell>USD Coin</TableCell>
              <TableCell className="tw:text-right">$1.00</TableCell>
              <TableCell className="tw:text-right">$20.00</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Cell>
      <Cell name="Empty">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Glyph name="search" />
            </EmptyMedia>
            <EmptyTitle>No results</EmptyTitle>
            <EmptyDescription>
              Try another name, or paste an address.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm">
              Clear search
            </Button>
          </EmptyContent>
        </Empty>
      </Cell>
    </div>
  </Part>
);
