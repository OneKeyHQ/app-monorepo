import platformEnv from '@onekeyhq/shared/src/platformEnv';
import type { IWebOpenAttribution } from '@onekeyhq/shared/src/utils/webOpenInAppLinkCore';
import type { ENotificationPushTopicTypes } from '@onekeyhq/shared/types/notification';

import { BaseScene } from '../../../base/baseScene';
import { LogToLocal, LogToServer } from '../../../base/decorators';

export class PageScene extends BaseScene {
  @LogToServer()
  @LogToLocal()
  public pageView(pageName: string) {
    setTimeout(() => {
      void import('@onekeyhq/shared/src/modules3rdParty/sentry').then(
        ({ addBreadcrumb }) => {
          addBreadcrumb({
            category: 'page',
            message: pageName,
            level: 'info',
          });
        },
      );
    });
    return { pageName };
  }

  @LogToServer()
  @LogToLocal()
  public appStart() {}

  /**
   * Mobile web "open in App" banner. Web events already carry `currentUrl`,
   * so the page's utm_* params come along without being repeated here.
   */
  @LogToServer()
  public webOpenInAppBanner(
    params:
      | { action: 'show' | 'dismiss' }
      | ({
          action: 'open' | 'openFailed' | 'download' | 'smartBannerReady';
        } & IWebOpenAttribution),
  ) {
    return params;
  }

  @LogToLocal()
  public jsVersion(params: {
    appVersion: string;
    buildNumber: string;
    bundleVersion: string;
    githubSHA: string;
  }) {
    return params;
  }

  @LogToServer()
  @LogToLocal()
  public navigationToggle() {}

  @LogToServer()
  @LogToLocal()
  public tabBarClick(tabName: string) {
    return { tabName };
  }

  @LogToServer()
  @LogToLocal()
  public openExternalUrl(params: { host: string; method: 'inApp' | 'system' }) {
    return params;
  }

  @LogToServer()
  @LogToLocal()
  public notificationItemClicked(
    notificationId: string,
    type: ENotificationPushTopicTypes | 'unknown',
    clickFrom: 'app' | 'system',
  ) {
    return { notificationId, type, clickFrom };
  }

  @LogToServer()
  @LogToLocal()
  public testWebEmbed() {
    return { test: 'test' };
  }

  @LogToServer({
    level: 'info',
    enqueueImmediately: platformEnv.isNative || platformEnv.isDesktop,
  })
  @LogToLocal()
  public jsReadyTime(duration: number) {
    return {
      duration,
    };
  }

  @LogToServer({
    level: 'info',
    enqueueImmediately: platformEnv.isNative || platformEnv.isDesktop,
  })
  @LogToLocal()
  public uiVisibleTime(duration: number) {
    return {
      duration,
    };
  }

  @LogToLocal()
  public dispatchUnlockJob() {
    return {};
  }

  @LogToLocal()
  public isAppLocked(isLock: boolean) {
    return { isLock };
  }

  @LogToLocal()
  public addUnlockJob() {
    return {};
  }

  @LogToLocal()
  public removeUnlockJob() {
    return {};
  }
}
