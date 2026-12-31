/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { Tool } from '@onekeyhq/components/src/desktop/parts';

import { States } from '../stage/cell';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

/**
 * An icon button in a top bar. Pressed, it gets darker and does not shrink: at this size that
 * could not be seen.
 */
const meta = {
  title: 'Window/Bar button',
  component: Tool,
  parameters: { own: true, wide: true },
} satisfies Meta<typeof Tool>;
export default meta;

export const Basic: StoryObj<typeof meta> = {
  args: { label: 'History', glyph: 'history' },
};

export const Kinds: StoryObj = {
  tags: ['!manifest'],
  render: () => (
    <div className="ws-bar" style={{ padding: 0, height: 'auto' }}>
      <States
        rows={[
          {
            name: 'button',
            draw: (held) => <Tool glyph="history" label="History" {...held} />,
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
              <Tool glyph="translate" label="Translate" data-on="" {...held} />
            ),
          },
        ]}
      />
    </div>
  ),
};
