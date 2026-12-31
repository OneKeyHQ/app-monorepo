/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Badge } from '@onekeyhq/components/src/desktop/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@onekeyhq/components/src/desktop/ui/table';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = { title: 'Containers/Table', component: Table } satisfies Meta<
  typeof Table
>;
export default meta;

export const Example: StoryObj = {
  render: () => (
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
  ),
};
