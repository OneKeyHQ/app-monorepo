// The address row over an open website: the page controls, the address, and what can be done with the page. The address is
// one field and holds everything about the site: whether it can be trusted, its domain, and at the end the network and the
// account it sees, each opening its own picker; a click anywhere else in it edits the address, where the path is too.
// Whether the site can be trusted always shows, in words when it is flagged; disconnecting is in what it opens. Short of
// room, the names at the end give way first; the domain is the last, and from its start: how it ends is who it is.
// The line under the row always shows: above it only the app can draw.
import { useLayoutEffect, useRef, useState } from 'react';

import { useIntl } from 'react-intl';

import { Button, Popover, Stack } from '@onekeyhq/components';
import { Glyph } from '@onekeyhq/components/src/desktop/Glyph';
import type { IGlyph } from '@onekeyhq/components/src/desktop/glyphs';
import { Tool } from '@onekeyhq/components/src/desktop/parts';
import { Tip } from '@onekeyhq/components/src/desktop/tip';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import { EShortcutEvents } from '@onekeyhq/shared/src/shortcuts/shortcuts.enum';
import { EHostSecurityLevel } from '@onekeyhq/shared/types/discovery';

import backgroundApiProxy from '../../../background/instance/backgroundApiProxy';
import { useShortcutsOnRouteFocused } from '../../../hooks/useShortcutsOnRouteFocused.desktop';
import { useBrowserTabActions } from '../../../states/jotai/contexts/discovery';
import { usePrimeAvailable } from '../../Prime/hooks/usePrimeAvailable';
import { DappInfoPopoverContent } from '../components/DappInfoPopoverContent';
import {
  TranslatePopoverContent,
  usePageTranslation,
} from '../hooks/usePageTranslation';
import { useUrlRiskConfig } from '../hooks/useUrlRiskConfig';
import { getWebviewWrapperRef, webviewRefs } from '../utils/explorerUtils';

import { Address, Risk } from './parts';
import { SiteAccounts } from './SiteAccounts';
import { SiteLight } from './SiteLight';
import { partsOf } from './tabRules';
import { DesktopBrowserTestIDs } from './testIDs';
import { useAskAddress } from './useAskAddress';
import { useRealAddress } from './useRealAddress';
import { useSiteAccounts } from './useSiteAccounts';
import { useSiteLoad } from './useSiteLoad';
import { useToggleBookmark } from './useTabs';

import type { IElectronWebView } from '../../../components/WebView/types';
import type { IWebTab } from '../types';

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
            data-testid={DesktopBrowserTestIDs.risk}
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
              <Button
                testID={DesktopBrowserTestIDs.disconnect}
                onPress={disconnect}
              >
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
            data-testid={DesktopBrowserTestIDs.translate}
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
  const onView = (act: (view: IElectronWebView) => void) => {
    try {
      const view = webviewRefs[id]?.innerRef as IElectronWebView | undefined;
      if (view) act(view);
    } catch {
      // Not ready for it yet, or gone.
    }
  };
  const loading = Boolean(load && !load.done);
  const justTurned = useTurned(loading);
  return (
    <div className="ws-site-nav">
      <Tool
        glyph="back"
        label={intl.formatMessage({ id: ETranslations.shortcut_go_back })}
        shortcut={EShortcutEvents.GoBackHistory}
        disabled={!tab.canGoBack}
        data-testid={DesktopBrowserTestIDs.back}
        onClick={() =>
          onView((view) => {
            if (!view.canGoBack()) return;
            view.stop();
            view.goBack();
          })
        }
      />
      <Tool
        glyph="forward"
        label={intl.formatMessage({ id: ETranslations.shortcut_go_forward })}
        shortcut={EShortcutEvents.GoForwardHistory}
        disabled={!tab.canGoForward}
        data-testid={DesktopBrowserTestIDs.forward}
        onClick={() => onView((view) => view.goForward())}
      />
      <Tool
        glyph={loading ? 'close' : 'reload'}
        label={intl.formatMessage({
          id: loading
            ? ETranslations.global_cancel
            : ETranslations.global_refresh,
        })}
        shortcut={loading ? undefined : EShortcutEvents.Refresh}
        data-testid={DesktopBrowserTestIDs.refresh}
        onClick={() => {
          if (justTurned()) return;
          onView((view) => {
            if (loading) view.stop();
            else getWebviewWrapperRef(id)?.reload();
          });
        }}
      />
    </div>
  );
}

// The address with what the site is and sees, then outside it what can be done with the page, in the place the start tab
// has its history.
function SiteField({ tab, load }: { tab: IWebTab; load: ILoad }) {
  const intl = useIntl();
  const { setPinnedTab } = useBrowserTabActions().current;
  const toggleBookmark = useToggleBookmark();
  const { id, url, isPinned, isBookmark } = tab;
  const { origin, host } = partsOf(url);
  const edit = useAskAddress(tab);
  const mark = () => toggleBookmark(tab);
  useShortcutsOnRouteFocused(EShortcutEvents.ChangeCurrentTabUrl, edit);
  useShortcutsOnRouteFocused(EShortcutEvents.AddOrRemoveBookmark, mark);
  useShortcutsOnRouteFocused(
    EShortcutEvents.PinOrUnpinTab,
    () => void setPinnedTab({ id, pinned: !isPinned }),
  );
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
          data-testid={DesktopBrowserTestIDs.bookmark}
          onClick={mark}
        />
      </div>
    </>
  );
}

export function SiteBar({ tab }: { tab: IWebTab }) {
  useRealAddress(tab);
  const load = useSiteLoad(tab);
  return (
    <>
      <SiteNav tab={tab} load={load} />
      <SiteField tab={tab} load={load} />
    </>
  );
}
