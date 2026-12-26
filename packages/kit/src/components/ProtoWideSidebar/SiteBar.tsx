// PROTO(wide-sidebar) — the top bar over an open website, settled 12-22: the same bar as every page, with the address
// where an opened page has its name.
// The address is one field and holds everything that is about it (12-24): what is known about the site, its domain, and at
// the end the network and the account it sees, each opening its own picker. The field always shows, so what belongs
// together does too; a click anywhere else in it edits the address. Not taken: the two outside the field, as before,
// the field cut in parts, and the two as one button. Its tools come under the pointer; a page that is translated and a
// bookmark stay. Whether the site can be trusted always shows, before the domain, and is written out when the site is
// flagged. The path is left to the editing view. Short of room, the names at the end
// give way first, then the tools; the domain is the last, and from its start: how it ends is who it is.
// The line under the bar always shows here: above it only the app can draw. Disconnect sits with what is known about the
// site. The app's own address bar stays mounted underneath, hidden: it keeps the shortcuts, writes a newly picked
// account or network back to the site and keeps the wallet in step. Taking its place means taking those over too.
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import {
  Button,
  Popover,
  Stack,
  XStack,
  useShortcuts,
} from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import {
  EDiscoveryModalRoutes,
  EModalRoutes,
} from '@onekeyhq/shared/src/routes';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';

import backgroundApiProxy from '../../background/instance/backgroundApiProxy';
import useAppNavigation from '../../hooks/useAppNavigation';
import {
  useBrowserBookmarkAction,
  useBrowserTabActions,
} from '../../states/jotai/contexts/discovery';
import { DappInfoPopoverContent } from '../../views/Discovery/components/DappInfoPopoverContent';
import {
  TranslatePopoverContent,
  usePageTranslation,
} from '../../views/Discovery/hooks/usePageTranslation';
import { useUrlRiskConfig } from '../../views/Discovery/hooks/useUrlRiskConfig';
import {
  getWebviewWrapperRef,
  webviewRefs,
} from '../../views/Discovery/utils/explorerUtils';
import { usePrimeAvailable } from '../../views/Prime/hooks/usePrimeAvailable';

import { partsOf } from './Account';
import { Glyph } from './Glyph';
import { Address, Risk, Tool } from './parts';
import { SiteAccounts } from './SiteAccounts';
import { SiteLight } from './SiteLight';
import { useSiteLoad } from './SiteLoading';
import { Tip } from './tip';
import { useSiteAccounts } from './useSiteAccounts';

import type { IGlyph } from './glyphs';
import type { IWebTab } from '../../views/Discovery/types';
import type { IElectronWebView } from '../WebView/types';

const RISK: Partial<
  Record<EHostSecurityLevel, { word: ETranslations; tone: string }>
> = {
  [EHostSecurityLevel.High]: {
    word: ETranslations.dapp_connect_malicious_site_warning,
    tone: 'critical',
  },
  [EHostSecurityLevel.Medium]: {
    word: ETranslations.dapp_connect_suspected_malicious_behavior,
    tone: 'caution',
  },
};

function useRisk(url: string, host: string) {
  const { hostSecurity, iconConfig } = useUrlRiskConfig(url);
  // The check keeps the last site's answer until the new one arrives; that says nothing about this site.
  const current =
    hostSecurity && !hostSecurity.isCheckFailed && hostSecurity.host === host
      ? hostSecurity
      : undefined;
  return {
    current,
    iconConfig,
    risk: current ? RISK[current.level] : undefined,
  };
}

// Before the domain, always: whether to trust the site comes before anything done on it. In words when it is flagged.
function Site({
  origin,
  url,
  host,
}: {
  origin: string;
  url: string;
  host: string;
}) {
  const { current, iconConfig, risk } = useRisk(url, host);
  const { accounts, refresh } = useSiteAccounts(origin);
  const intl = useIntl();
  const [isOpen, setIsOpen] = useState(false);
  const trusted = current?.level === EHostSecurityLevel.Security;
  // What was found, not only what the button is for: the icon and its color say nothing to a screen reader. In the app's
  // words, as the panel it opens; nothing is said of a site before there is an answer, or when the check failed.
  let found = risk?.word;
  if (trusted) found = ETranslations.dapp_connect_verified_site;
  else if (current?.level === EHostSecurityLevel.Unknown) {
    found = ETranslations.browser_risk_detection_unknown;
  }
  const label = [ETranslations.browser_risk_detection, found]
    .flatMap((id) => (id ? intl.formatMessage({ id }) : []))
    .join(': ');
  let glyph: IGlyph = 'info';
  if (risk) glyph = 'warning';
  else if (trusted) glyph = 'shield';
  const disconnect = async () => {
    setIsOpen(false);
    await backgroundApiProxy.serviceDApp.disconnectWebsite({
      origin,
      storageType: 'injectedProvider',
      entry: 'Browser',
    });
    void refresh();
  };
  return (
    <Popover
      placement="bottom-start"
      title={intl.formatMessage({ id: ETranslations.global_info })}
      open={isOpen}
      onOpenChange={setIsOpen}
      renderTrigger={
        <Tip label={label} side="bottom" disabled={isOpen}>
          <Risk
            glyph={glyph}
            tone={trusted ? 'success' : risk?.tone}
            word={risk ? intl.formatMessage({ id: risk.word }) : undefined}
            data-open={isOpen ? '' : undefined}
            aria-label={label}
          />
        </Tip>
      }
      renderContent={({ closePopover }) => (
        <>
          <DappInfoPopoverContent
            iconConfig={iconConfig}
            hostSecurity={current}
            closePopover={closePopover}
          />
          {accounts?.length ? (
            <Stack px="$5" pb="$5">
              <Button testID="ws-site-disconnect" onPress={disconnect}>
                {intl.formatMessage({ id: ETranslations.explore_disconnect })}
              </Button>
            </Stack>
          ) : null}
        </>
      )}
    />
  );
}

function Translate({ id }: { id: string }) {
  const intl = useIntl();
  const { isPrimeAvailable } = usePrimeAvailable();
  const {
    isTranslated,
    handleTranslate,
    handleRetranslate,
    handleTranslateTestAIError,
  } = usePageTranslation(id);
  const [isOpen, setIsOpen] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const label = intl.formatMessage({
    id: ETranslations.browser_translate_settings_title,
  });
  if (!isPrimeAvailable) return null;
  return (
    <Popover
      placement="bottom-end"
      title={label}
      open={isOpen}
      onOpenChange={(value) => {
        if (!value) setShowSettings(false);
        setIsOpen(value);
      }}
      renderTrigger={
        <Tip label={label} side="bottom" disabled={isOpen}>
          <button
            type="button"
            className="ws-tool"
            data-on={isTranslated ? '' : undefined}
            data-open={isOpen ? '' : undefined}
            aria-label={label}
          >
            <Glyph name="translate" />
          </button>
        </Tip>
      }
      renderContent={
        <TranslatePopoverContent
          isTranslated={isTranslated}
          onTranslate={handleTranslate}
          onRetranslate={handleRetranslate}
          onTestAITranslateError={handleTranslateTestAIError}
          showSettings={showSettings}
          onShowSettingsChange={setShowSettings}
        />
      }
    />
  );
}

type ILoad = ReturnType<typeof useSiteLoad>;

// Refresh and Stop are one button, and it turns into the other under the pointer: the second click of a double click would
// stop the load, and a click meant to stop one just done would load it again. So none counts right after it has turned.
const TURN_MS = 500;
function useTurned(loading: boolean) {
  const turned = useRef({ loading, at: -TURN_MS });
  useLayoutEffect(() => {
    if (turned.current.loading === loading) return;
    turned.current = { loading, at: performance.now() };
  }, [loading]);
  return () => performance.now() - turned.current.at < TURN_MS;
}

function SiteNav({ tab, load }: { tab: IWebTab; load: ILoad }) {
  const intl = useIntl();
  const { id } = tab;
  const view = () => webviewRefs[id]?.innerRef as IElectronWebView | undefined;
  const loading = Boolean(load && !load.done);
  const justTurned = useTurned(loading);
  return (
    <XStack className="ws-site-nav">
      <Tool
        glyph="back"
        label={intl.formatMessage({ id: ETranslations.shortcut_go_back })}
        shortcut={EShortcutEvents.GoBackHistory}
        disabled={!tab.canGoBack}
        onClick={() => view()?.goBack()}
      />
      <Tool
        glyph="forward"
        label={intl.formatMessage({ id: ETranslations.shortcut_go_forward })}
        shortcut={EShortcutEvents.GoForwardHistory}
        disabled={!tab.canGoForward}
        onClick={() => view()?.goForward()}
      />
      <Tool
        glyph={loading ? 'close' : 'reload'}
        label={intl.formatMessage({
          id: loading
            ? ETranslations.global_cancel
            : ETranslations.global_refresh,
        })}
        shortcut={loading ? undefined : EShortcutEvents.Refresh}
        onClick={() => {
          if (justTurned()) return;
          if (loading) view()?.stop();
          else getWebviewWrapperRef(id)?.reload();
        }}
      />
    </XStack>
  );
}

// The address with what the site is and sees, then outside it what can be done with the page (12-24): always there, in the
// place the Start Tab has its history.
function SiteField({ tab, load }: { tab: IWebTab; load: ILoad }) {
  const intl = useIntl();
  const navigation = useAppNavigation();
  const { setWebTabData } = useBrowserTabActions().current;
  const { addOrUpdateBrowserBookmark, removeBrowserBookmark } =
    useBrowserBookmarkAction().current;
  const { id, url } = tab;
  const { origin, host } = partsOf(url);

  const edit = useCallback(() => {
    navigation.pushModal(EModalRoutes.DiscoveryModal, {
      screen: EDiscoveryModalRoutes.SearchModal,
      params: { useCurrentWindow: !tab.isPinned, tabId: id, url },
    });
  }, [id, navigation, tab.isPinned, url]);
  useShortcuts(EShortcutEvents.ChangeCurrentTabUrl, edit);

  const isBookmark = tab.isBookmark ?? false;
  const toggleBookmark = () => {
    if (isBookmark) void removeBrowserBookmark(url);
    else {
      void addOrUpdateBrowserBookmark({
        url,
        title: tab.title ?? '',
        logo: undefined,
        sortIndex: undefined,
      });
    }
    void setWebTabData({ id, isBookmark: !isBookmark });
  };
  return (
    <>
      <Address
        host={host}
        url={url}
        loading={<SiteLight load={load} />}
        risk={<Site origin={origin} url={url} host={host} />}
        onEdit={edit}
      >
        {origin ? <SiteAccounts origin={origin} host={host} /> : null}
      </Address>
      <div className="ws-page-tools">
        <Translate id={id} />
        <Tool
          glyph={isBookmark ? 'starOn' : 'star'}
          label={intl.formatMessage({
            id: isBookmark
              ? ETranslations.explore_remove_bookmark
              : ETranslations.explore_add_bookmark,
          })}
          shortcut={EShortcutEvents.AddOrRemoveBookmark}
          onClick={toggleBookmark}
        />
      </div>
    </>
  );
}

export function SiteBar({ tab }: { tab: IWebTab }) {
  const load = useSiteLoad(tab);
  return (
    <>
      <SiteNav tab={tab} load={load} />
      <SiteField tab={tab} load={load} />
    </>
  );
}
