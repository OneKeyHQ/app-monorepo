/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import { Count } from '@onekeyhq/components/src/desktop/parts';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

/**
 * How many are new, or a dot while no number is known.
 */
const meta = {
  title: 'Window/Count',
  component: Count,
  parameters: { own: true, wide: true },
} satisfies Meta<typeof Count>;
export default meta;

export const Kinds: StoryObj = {
  parameters: { line: true },
  render: () => (
    <>
      {[undefined, 1, 12, 120].map((value) => (
        <span key={value ?? 'dot'} className="ws-tool">
          <Glyph name="bell" />
          <Count value={value} />
        </span>
      ))}
    </>
  ),
};
