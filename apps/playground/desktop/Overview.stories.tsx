// Everything on one page, to judge the components beside each other: the very stories of the other files.
/* oxlint-disable onekey/require-testid -- stories: nothing here is tested by its id. */
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

import { Button } from '@onekeyhq/components/src/desktop/ui/button';

import * as Address from './browser/Address.stories';
import * as NetworkAndAccount from './browser/NetworkAndAccount.stories';
import * as TabStrip from './browser/TabStrip.stories';
import * as AppDialog from './containers/AppDialog.stories';
import * as Command from './containers/Command.stories';
import * as ContextMenu from './containers/ContextMenu.stories';
import * as Dialog from './containers/Dialog.stories';
import * as DropdownMenu from './containers/DropdownMenu.stories';
import * as Empty from './containers/Empty.stories';
import * as Item from './containers/Item.stories';
import * as Popover from './containers/Popover.stories';
import * as Table from './containers/Table.stories';
import * as Tooltip from './containers/Tooltip.stories';
import * as Avatar from './controls/Avatar.stories';
import * as Badge from './controls/Badge.stories';
import * as ButtonStories from './controls/Button.stories';
import * as Input from './controls/Input.stories';
import * as InputGroup from './controls/InputGroup.stories';
import * as Keys from './controls/Keys.stories';
import * as PasscodeField from './controls/PasscodeField.stories';
import * as Separator from './controls/Separator.stories';
import * as Skeleton from './controls/Skeleton.stories';
import * as Spinner from './controls/Spinner.stories';
import * as Tabs from './controls/Tabs.stories';
import * as Textarea from './controls/Textarea.stories';
import * as Toggle from './controls/Toggle.stories';
import * as ToggleGroup from './controls/ToggleGroup.stories';
import * as Results from './search/Results.stories';
import { Cell, Part } from './stage/cell';
import * as Together from './together/Together.stories';
import * as Values from './Values.stories';
import * as Account from './window/Account.stories';
import * as BarButton from './window/BarButton.stories';
import * as Count from './window/Count.stories';
import * as Page from './window/Page.stories';

import type { Meta, StoryObj } from '@storybook/react-native-web-vite';

type IFile = { default: Meta } & Record<string, unknown>;
const PARTS: Array<{ title: string; files: IFile[] }> = [
  { title: 'Values', files: [Values] },
  {
    title: 'Controls',
    files: [
      ButtonStories,
      Toggle,
      ToggleGroup,
      Tabs,
      Input,
      InputGroup,
      PasscodeField,
      Textarea,
      Badge,
      Keys,
      Avatar,
      Spinner,
      Skeleton,
      Separator,
    ],
  },
  {
    title: 'Containers',
    files: [
      Tooltip,
      Popover,
      DropdownMenu,
      ContextMenu,
      AppDialog,
      Dialog,
      Command,
      Item,
      Table,
      Empty,
    ],
  },
  { title: 'Window', files: [Page, Account, BarButton, Count] },
  { title: 'Browser', files: [TabStrip, Address, NetworkAndAccount] },
  { title: 'Search', files: [Results] },
  { title: 'Together', files: [Together] },
];

const words = (name: string) =>
  name.replace(/(?<=[a-z])(?=[A-Z])/g, ' ').toLowerCase();

// Each of a file's stories in a cell of its own, but for the plain one, which the others show as well.
function File({ file }: { file: IFile }) {
  const { default: meta, __namedExportsOrder: order, ...stories } = file;
  const title = meta.title?.split('/').pop() ?? '';
  // A module lists its exports by the alphabet; Storybook adds the order they are written in.
  const shown = ((order as string[] | undefined) ?? Object.keys(stories))
    .filter((key) => key !== 'Basic')
    .map((key) => ({ key, ...(stories[key] as StoryObj) }));
  return shown.map(({ key, name, parameters, render }) => {
    const { wide, own, line } = { ...meta.parameters, ...parameters };
    const Drawn = render as () => ReactNode;
    return (
      <Cell
        key={key}
        name={name ?? (shown.length > 1 ? `${title}, ${words(key)}` : title)}
        wide={Boolean(wide)}
        own={Boolean(own)}
        line={Boolean(line)}
      >
        <Drawn />
      </Cell>
    );
  });
}

const PLACE = '$$components_page_place';

function Everything() {
  const scroller = useRef<HTMLDivElement>(null);
  // Where it was before a reload, else its top: the list of a Command brings its chosen row into view once it is drawn, and
  // the page with it, so for a moment only the hand moves it.
  useEffect(() => {
    const page = scroller.current;
    if (!page) return undefined;
    const top = Number(sessionStorage.getItem(PLACE) ?? 0);
    const stay = () => {
      page.scrollTop = top;
    };
    const keep = () => sessionStorage.setItem(PLACE, String(page.scrollTop));
    const free = () => {
      page.removeEventListener('scroll', stay);
      page.addEventListener('scrollend', keep);
    };
    stay();
    page.addEventListener('scroll', stay);
    const byHand = ['wheel', 'pointerdown', 'keydown'];
    byHand.forEach((name) => document.addEventListener(name, free));
    const timer = setTimeout(free, 1000);
    return () => {
      clearTimeout(timer);
      byHand.forEach((name) => document.removeEventListener(name, free));
    };
  }, []);
  return (
    <div ref={scroller} className="sk-scroll">
      <nav className="sk-nav" data-ws-reset="">
        {PARTS.map(({ title }) => (
          <Button
            key={title}
            variant="ghost"
            size="sm"
            onClick={() =>
              document.getElementById(`sk-${title}`)?.scrollIntoView()
            }
          >
            {title}
          </Button>
        ))}
      </nav>
      <div className="sk-page">
        {PARTS.map(({ title, files }) => (
          <Part key={title} id={`sk-${title}`} title={title}>
            <div className="sk-grid">
              {files.map((file) => (
                <File key={file.default.title} file={file} />
              ))}
            </div>
          </Part>
        ))}
      </div>
    </div>
  );
}

const meta = {
  title: 'Overview',
  tags: ['!autodocs', '!manifest'],
  parameters: { bare: true },
} satisfies Meta;
export default meta;

export const All: StoryObj = { render: () => <Everything /> };
