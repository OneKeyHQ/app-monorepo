import { useLayoutEffect, useRef, useState } from 'react';

import { createRoot } from 'react-dom/client';

import HardwareThemeDemoDeviceSurface from '@onekeyhq/kit/src/views/AccountManagerStacks/pages/HardwareHomeScreen/HardwareThemeDemoDeviceSurface';
import { themeWorkbenchChannel } from '@onekeyhq/kit/src/views/AccountManagerStacks/pages/HardwareHomeScreen/themeDemoBridge';
import type { IThemeWorkbenchState } from '@onekeyhq/kit/src/views/AccountManagerStacks/pages/HardwareHomeScreen/themeDemoBridge';

import './themeWorkbench.css';

function ThemeWorkbench() {
  const frame = useRef<HTMLIFrameElement>(null);
  const appPane = useRef<HTMLDivElement>(null);
  const [pane, setPane] = useState<'app' | 'device'>('app');
  const [state, setState] = useState<IThemeWorkbenchState | null>(null);
  const last = useRef<IThemeWorkbenchState | null>(null);
  const deviceTheme = useRef<IThemeWorkbenchState['current'] | null>(null);
  const zh = (state?.lang ?? globalThis.navigator.language).startsWith('zh');

  function requestState() {
    frame.current?.contentWindow?.postMessage(
      { channel: themeWorkbenchChannel, type: 'ready' },
      globalThis.location.origin,
    );
  }

  useLayoutEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.source !== frame.current?.contentWindow ||
        event.origin !== globalThis.location.origin ||
        event.data?.channel !== themeWorkbenchChannel ||
        event.data.type !== 'state'
      )
        return;
      const next: IThemeWorkbenchState = event.data;
      if (next.stage === 'reconnecting') {
        deviceTheme.current = next.selected;
      } else if (!last.current || last.current.current !== next.current) {
        deviceTheme.current = next.current;
      }
      if (
        next.stage === 'confirming' &&
        next.requestId !== last.current?.requestId
      )
        setPane('device');
      if (next.stage === 'idle' && last.current?.stage === 'confirming')
        setPane('app');
      last.current = next;
      setState({ ...next, current: deviceTheme.current ?? next.current });
    };
    globalThis.addEventListener('message', receive);
    requestState();
    return () => globalThis.removeEventListener('message', receive);
  }, []);

  useLayoutEffect(() => {
    const area = appPane.current;
    if (!area) return;
    const size = () => {
      const { width, height } = area.getBoundingClientRect();
      if (!width || !height) return;
      const scale = globalThis.matchMedia('(max-width: 759px)').matches
        ? 1
        : Math.min(1, width / 1060);
      const style = frame.current?.style;
      if (!style) return;
      style.width = `${width / scale}px`;
      style.height = `${height / scale}px`;
      style.transform = `scale(${scale})`;
    };
    size();
    const observer = new ResizeObserver(size);
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  function decide(allow: boolean) {
    const active = last.current;
    if (!active?.requestId || active.stage !== 'confirming') return;
    frame.current?.contentWindow?.postMessage(
      {
        channel: themeWorkbenchChannel,
        type: 'decision',
        requestId: active.requestId,
        allow,
      },
      globalThis.location.origin,
    );
  }

  return (
    <main className="theme-workbench" data-pane={pane}>
      <nav
        className="theme-mobile-switch"
        aria-label={zh ? '演示视图' : 'Demo views'}
      >
        <button
          type="button"
          aria-pressed={pane === 'app'}
          data-testid="theme-workbench-tab-app"
          onClick={() => setPane('app')}
        >
          OneKey App
        </button>
        <button
          type="button"
          aria-pressed={pane === 'device'}
          data-testid="theme-workbench-tab-device"
          onClick={() => setPane('device')}
        >
          OneKey Pro 2
        </button>
      </nav>
      <section className="theme-app-pane" aria-label="OneKey App">
        <header className="theme-pane-header">OneKey App</header>
        <div className="theme-frame-area" ref={appPane}>
          <iframe
            ref={frame}
            name="onekey-theme-demo-app"
            title="OneKey App"
            data-testid="theme-workbench-app"
            src="/pro2-theme-demo?app-frame=1"
            onLoad={requestState}
          />
        </div>
      </section>
      <section
        className="theme-device-pane"
        data-testid="theme-workbench-device"
        aria-label={zh ? '模拟 OneKey Pro 2' : 'Simulated OneKey Pro 2'}
      >
        <header className="theme-pane-header">
          OneKey Pro 2 <span>{zh ? '模拟设备' : 'Simulator'}</span>
        </header>
        <div className="theme-device-stage">
          {state ? (
            <HardwareThemeDemoDeviceSurface state={state} onDecision={decide} />
          ) : null}
        </div>
      </section>
    </main>
  );
}

export function mountThemeWorkbench(root: HTMLElement) {
  document.title = 'OneKey App · OneKey Pro 2';
  createRoot(root).render(<ThemeWorkbench />);
}
