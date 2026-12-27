// The desktop's global search, on shadcn's components. It is the page of the app's own search route, so whatever opens the
// search opens it, and results open as they do everywhere else. The route's own window is out of sight (searchCss.ts).
import { useCallback, useEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { useShortcuts } from '@onekeyhq/components';
import { CommandDialog } from '@onekeyhq/components/src/desktop/ui/command';
import { EJotaiContextStoreNames } from '@onekeyhq/kit-bg/src/states/jotai/atoms/jotaiContextStoreMap';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import type {
  EUniversalSearchPages,
  IUniversalSearchParamList,
} from '@onekeyhq/shared/src/routes/universalSearch';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import { EAccountSelectorSceneName } from '@onekeyhq/shared/types';
import {
  EUniversalSearchSource,
  EUniversalSearchType,
} from '@onekeyhq/shared/types/search';

import { AccountSelectorProviderMirror } from '../../../components/AccountSelector';
import useAppNavigation from '../../../hooks/useAppNavigation';
import { useRouteIsFocused } from '../../../hooks/useRouteIsFocused';
import { useActiveAccount } from '../../../states/jotai/contexts/accountSelector';
import { useUniversalSearchActions } from '../../../states/jotai/contexts/universalSearch';
import { DiscoveryBrowserProviderMirror } from '../../Discovery/components/DiscoveryBrowserProviderMirror';
import { HomeTokenListProviderMirrorWrapper } from '../../Home/components/HomeTokenListProvider';
import { MarketWatchListProviderMirror } from '../../Market/MarketWatchListProviderMirror';
import { MarketWatchListProviderMirrorV2 } from '../../Market/MarketWatchListProviderMirrorV2';

import { OpenResult } from './OpenResult';
import { Results } from './Results';

import type { IPick } from './Results';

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

  const actions = useUniversalSearchActions();
  useEffect(() => {
    void actions.current.clearAllRecentSearch();
  }, [actions]);

  // While the app is locked, or another of its windows has come up over the route, the search steps aside; it is back, with
  // what was typed, when that is gone.
  const isOnTop = useRouteIsFocused();

  const hasPicked = useRef(false);
  const pick = useCallback((next: IPick) => {
    hasPicked.current = true;
    setPicked(next);
    setOpen(false);
  }, []);
  useShortcuts(
    EShortcutEvents.UniversalSearch,
    // Stepped aside it has nothing to close, and closing is what takes the route away.
    useCallback(() => {
      if (isOnTop) setOpen(false);
    }, [isOnTop]),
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
    if (!isOnTop) return undefined;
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
  }, [isOnTop]);

  return (
    <div data-ws-search={isOnTop ? '' : 'under'}>
      <CommandDialog
        open={open && isOnTop}
        onOpenChange={(next) => setOpen(next)}
        onOpenChangeComplete={(next) => {
          if (!next && !open) leave();
        }}
        // Given back above. Left to itself, with no button of its own it goes to whatever opened a menu last.
        finalFocus={false}
        title={intl.formatMessage({ id: ETranslations.global_search })}
        description={intl.formatMessage({
          id: ETranslations.global_search_everything,
        })}
        // 768 by 504, of glass: nearly whole, with what is behind blurred to a tint.
        // Its corner is a row's, 10, and the 8 between them. The page behind it is not blurred, as it is behind other
        // dialogs, so a shadow keeps it off the page.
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
          source={source}
        />
      </CommandDialog>
      {run && picked ? <OpenResult {...picked} source={source} /> : null}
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

export default function SearchPage(props: IRouteProps) {
  return (
    <AccountSelectorProviderMirror config={HOME} enabledNum={NUM}>
      <MarketWatchListProviderMirrorV2
        storeName={EJotaiContextStoreNames.marketWatchListV2}
      >
        <MarketWatchListProviderMirror
          storeName={EJotaiContextStoreNames.marketWatchList}
        >
          <DiscoveryBrowserProviderMirror>
            <WithTokens {...props} />
          </DiscoveryBrowserProviderMirror>
        </MarketWatchListProviderMirror>
      </MarketWatchListProviderMirrorV2>
    </AccountSelectorProviderMirror>
  );
}
