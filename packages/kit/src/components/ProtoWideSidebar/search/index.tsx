// PROTO(search) — the app's global search on shadcn's components (12-24; settled 12-25). It stands in for the
// page inside the app's own search route, so the sidebar's button, ⌘K and the Market page's field all open it, and
// results open just as they do today. The route's own window is hidden behind it (css.ts).
import { useCallback, useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { useShortcuts } from '@onekeyhq/components';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EUniversalSearchPages } from '@onekeyhq/shared/src/routes/universalSearch';
import type { IUniversalSearchParamList } from '@onekeyhq/shared/src/routes/universalSearch';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';

import useAppNavigation from '../../../hooks/useAppNavigation';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { DiscoveryBrowserProviderMirror } from '../../../views/Discovery/components/DiscoveryBrowserProviderMirror';
import { HomeTokenListProviderMirrorWrapper } from '../../../views/Home/components/HomeTokenListProvider';
import { MarketWatchListProviderMirror } from '../../../views/Market/MarketWatchListProviderMirror';
import { MarketWatchListProviderMirrorV2 } from '../../../views/Market/MarketWatchListProviderMirrorV2';
import { UniversalSearchProviderMirror } from '../../../views/UniversalSearch/pages/UniversalSearchProviderMirror';
import { UniversalSearchRouter } from '../../../views/UniversalSearch/router';
import { AccountSelectorProviderMirror } from '../../AccountSelector';
import { CommandDialog } from '../shadcn/ui/command';

import { Run } from './Run';
import { Search as Results } from './Search';

import type { IPick } from './Search';

const HOME = { sceneName: EAccountSelectorSceneName.home, sceneUrl: '' };
const NUM = [0];

type IRouteProps = {
  route?: {
    params?: IUniversalSearchParamList[EUniversalSearchPages.UniversalSearch];
  };
};

function Search({ route }: IRouteProps) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<IPick>();
  const [run, setRun] = useState(false);
  const params = route?.params;
  const source = params?.source ?? EUniversalSearchSource.Unknown;

  const hasPicked = useRef(false);
  const pick = useCallback((next: IPick) => {
    hasPicked.current = true;
    setPicked(next);
    setOpen(false);
  }, []);
  useShortcuts(
    EShortcutEvents.UniversalSearch,
    useCallback(() => setOpen(false), []),
  );
  // Whatever was opened takes the route away itself; asking about a possible private key does not.
  const here = useRef(true);
  // Closed without opening anything, the keyboard goes back to where it was, such as the sidebar's button.
  const [from] = useState(() => document.activeElement);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      setTimeout(() => {
        if (hasPicked.current || document.activeElement !== document.body) {
          return;
        }
        if (from instanceof HTMLElement && from.isConnected) {
          // Without its ring, or the button would also open its tooltip.
          const quietly: FocusOptions & { focusVisible?: boolean } = {
            preventScroll: true,
            focusVisible: false,
          };
          from.focus(quietly);
        }
      }, 50);
    };
  }, [from]);
  const leave = () => {
    if (!picked) navigation.pop();
    else {
      setRun(true);
      setTimeout(
        () => {
          if (here.current) navigation.pop();
        },
        picked.hex64 ? 50 : 1500,
      );
    }
  };
  // The app closes its top window on Escape too, on its own listener; here Escape belongs to the search alone, which
  // closes the way it opened.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === 'keydown') setOpen(false);
    };
    // Its listener is on the key coming up.
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('keyup', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('keyup', onKey, true);
    };
  }, []);

  return (
    <div data-ws-search="">
      <CommandDialog
        open={open}
        onOpenChange={(next) => setOpen(next)}
        onOpenChangeComplete={(next) => {
          if (!next) leave();
        }}
        title={intl.formatMessage({ id: ETranslations.global_search })}
        description={intl.formatMessage({
          id: ETranslations.global_search_everything,
        })}
        // 768 by 504, of glass (12-24): nearly whole, with what is behind blurred to a tint.
        // Its corner is a row's, 10, and the 8 between them. The page behind it is not blurred, as it is behind other
        // dialogs, so a shadow keeps it off the page (12-25).
        className="tw:top-1/2 tw:h-126 tw:max-h-[calc(100vh-4rem)] tw:-translate-y-1/2 tw:bg-popover/82 tw:backdrop-blur-2xl tw:backdrop-saturate-150 tw:sm:max-w-192 tw:rounded-2xl! tw:shadow-2xl tw:*:data-[slot=command]:rounded-2xl! tw:*:data-[slot=command]:bg-transparent"
      >
        <Results
          query={query}
          setQuery={setQuery}
          kinds={params?.filterTypes}
          initialKind={
            params?.initialTab === 'dapp'
              ? EUniversalSearchType.Dapp
              : undefined
          }
          marketFirst={
            params?.initialTab === 'market' ||
            source === EUniversalSearchSource.Market
          }
          pick={pick}
        />
      </CommandDialog>
      {run && picked ? <Run {...picked} source={source} /> : null}
    </div>
  );
}

function WithTokens(props: IRouteProps) {
  const { activeAccount } = useActiveAccount({ num: 0 });
  return (
    <HomeTokenListProviderMirrorWrapper
      accountId={activeAccount?.account?.id ?? ''}
    >
      <Search {...props} />
    </HomeTokenListProviderMirrorWrapper>
  );
}

function SearchRoute(props: IRouteProps) {
  return (
    <AccountSelectorProviderMirror config={HOME} enabledNum={NUM}>
      <MarketWatchListProviderMirrorV2
        storeName={EJotaiContextStoreNames.marketWatchListV2}
      >
        <MarketWatchListProviderMirror
          storeName={EJotaiContextStoreNames.marketWatchList}
        >
          <DiscoveryBrowserProviderMirror>
            <UniversalSearchProviderMirror
              storeName={EJotaiContextStoreNames.universalSearch}
            >
              <WithTokens {...props} />
            </UniversalSearchProviderMirror>
          </DiscoveryBrowserProviderMirror>
        </MarketWatchListProviderMirror>
      </MarketWatchListProviderMirrorV2>
    </AccountSelectorProviderMirror>
  );
}

export function takeSearch() {
  const page = UniversalSearchRouter.find(
    ({ name }) => name === EUniversalSearchPages.UniversalSearch,
  );
  if (page) page.component = SearchRoute as typeof page.component;
}
