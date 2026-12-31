/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage,
} from '@onekeyhq/components/src/desktop/ui/avatar';

import { btc, eth, logoOf, sol } from '../stage/samples';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

const meta = { title: 'Controls/Avatar', component: Avatar } satisfies Meta<
  typeof Avatar
>;
export default meta;

export const Kinds: StoryObj = {
  parameters: { line: true },
  render: () => (
    <>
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
    </>
  ),
};
