import { useState } from 'react';

import Shell from '@onekeyhq/components/src/content/Pro2Device/shell-pro2-black@3x.png';

import './HardwareThemeDemoDeviceSurface.css';
import {
  themeDemoHomeImages,
  themeDemoPortfolioImages,
} from './hardwareThemeDemoPortfolio';
import { themeOptions } from './hardwareThemeDemoPresets';
import Boot from './theme-demo-assets/firmware-boot-crest.png';

import type { IThemeDemoId } from './hardwareThemeDemoPresets';

export type IHardwareThemeDemoState = {
  stage:
    | 'idle'
    | 'confirming'
    | 'sending'
    | 'saving'
    | 'restarting'
    | 'reconnecting'
    | 'success'
    | 'error';
  current: IThemeDemoId;
  selected: IThemeDemoId;
  lang: 'zh' | 'en';
  requestId: string | null;
  errorKind?: 'apply' | 'readback' | null;
};

function StatusBar() {
  return (
    <div className="pro2-simulator__status" aria-hidden="true">
      <svg viewBox="0 0 24 16" focusable="false">
        <path fill="currentColor" d="M3 1h4v2H3zM2 4h6v6H6v5H4v-5H2z" />
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          d="m14 4 7 7-4 3V2l4 3-7 7"
        />
      </svg>
      <i />
    </div>
  );
}

function DeviceAuthorization({
  zh,
  onDecision,
}: {
  zh: boolean;
  onDecision: (allow: boolean) => void;
}) {
  return (
    <>
      <StatusBar />
      <div className="pro2-simulator__prompt">
        <h2>{zh ? '应用主题？' : 'Apply theme?'}</h2>
        <p className="pro2-simulator__restart-notice">
          {zh
            ? '设备需要重新启动以应用主题。'
            : 'Your device will restart to apply the theme.'}
        </p>
      </div>
      <div className="pro2-simulator__actions">
        <button
          type="button"
          className="pro2-simulator__secondary"
          data-testid="hardware-theme-device-reject"
          onClick={() => onDecision(false)}
        >
          {zh ? '取消' : 'Cancel'}
        </button>
        <button
          type="button"
          data-testid="hardware-theme-device-confirm"
          onClick={() => onDecision(true)}
        >
          {zh ? '确认' : 'Confirm'}
        </button>
      </div>
    </>
  );
}

function DeviceContents({
  state,
  onDecision,
}: {
  state: IHardwareThemeDemoState;
  onDecision: (allow: boolean) => void;
}) {
  const { stage, lang, current, selected } = state;
  const [showHome, setShowHome] = useState(false);
  const [errorClosed, setErrorClosed] = useState(false);
  const zh = lang === 'zh';

  const restarted =
    stage === 'reconnecting' ||
    stage === 'success' ||
    (stage === 'error' && state.errorKind === 'readback');
  if (stage === 'idle' || restarted || (stage === 'error' && errorClosed)) {
    const rendered = restarted ? selected : current;
    const images = showHome ? themeDemoHomeImages : themeDemoPortfolioImages;
    const label = zh
      ? `${themeOptions[rendered].zh}主题的设备首页`
      : `${themeOptions[rendered].en} device home`;
    return (
      <button
        type="button"
        className="pro2-simulator__preview"
        aria-label={
          zh ? '切换设备首页和资产页' : 'Switch device home and Portfolio'
        }
        onClick={() => setShowHome((visible) => !visible)}
      >
        <img
          className="pro2-simulator__screen-image"
          src={String(images[rendered])}
          alt={label}
          draggable={false}
          data-testid={`hardware-theme-image-${rendered}-${showHome ? 'home' : 'portfolio'}`}
        />
      </button>
    );
  }

  if (stage === 'restarting') {
    return (
      <img
        className="pro2-simulator__boot"
        src={String(Boot)}
        alt={zh ? 'OneKey 正在启动' : 'OneKey is starting'}
      />
    );
  }

  if (stage === 'confirming')
    return <DeviceAuthorization zh={zh} onDecision={onDecision} />;

  if (stage === 'error') {
    return (
      <>
        <StatusBar />
        <div className="pro2-simulator__prompt">
          <h2>{zh ? '主题设置失败' : 'Theme update failed'}</h2>
          <p>
            {zh
              ? '保留原主题，请在 App 中重试。'
              : 'Your previous theme is still active. Try again in the app.'}
          </p>
        </div>
        <div className="pro2-simulator__actions">
          <button
            type="button"
            data-testid="hardware-theme-device-close"
            onClick={() => setErrorClosed(true)}
          >
            {zh ? '关闭' : 'Close'}
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <StatusBar />
      <div className="pro2-simulator__activity">
        <div className="pro2-simulator__waiting-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <h2>{zh ? '正在应用主题' : 'Applying theme'}</h2>
      </div>
    </>
  );
}

export default function HardwareThemeDemoDeviceSurface({
  state,
  onDecision,
}: {
  state: IHardwareThemeDemoState;
  onDecision: (allow: boolean) => void;
}) {
  return (
    <div className="pro2-simulator" data-testid="hardware-theme-device-panel">
      <img
        src={String(Shell)}
        alt=""
        className="pro2-simulator__shell"
        draggable={false}
      />
      <div
        className="pro2-simulator__screen"
        data-testid="hardware-theme-device-screen"
      >
        <div
          className="pro2-simulator__page"
          data-testid={`hardware-theme-device-state-${state.stage}`}
        >
          <DeviceContents
            key={`${state.requestId ?? 'idle'}-${state.stage === 'saving' ? 'sending' : state.stage}`}
            state={state}
            onDecision={onDecision}
          />
        </div>
      </div>
    </div>
  );
}
