import type { FC } from 'react';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

import { toPlainErrorObject } from '@onekeyhq/shared/src/errors/utils/errorUtils';
import { defaultLogger } from '@onekeyhq/shared/src/logger/logger';
import stringUtils from '@onekeyhq/shared/src/utils/stringUtils';

import type { IInpageProviderWebViewProps, IWebViewRef } from './types';
import type { IWebViewWrapperRef } from '@onekeyfe/onekey-cross-webview';

/**
 * The one origin the app exchanges messages with: that of the address the
 * frame is given. None for an address without an origin, such as `data:`.
 */
function getFrameOrigin(src: string) {
  try {
    const { origin } = new URL(src, globalThis.location.href);
    return origin === 'null' ? undefined : origin;
  } catch {
    return undefined;
  }
}

function logFrameError(step: 'send' | 'receive', error: unknown) {
  // The kind of error only: its text can quote the message.
  const { name, className, code } = toPlainErrorObject(error);
  defaultLogger.app.error.log(
    `Web frame message ${step} failed: ${stringUtils.stableStringify({
      name,
      className,
      code,
    })}`,
  );
}

const InpageProviderIframe: FC<IInpageProviderWebViewProps> = forwardRef(
  ({ src = '', receiveHandler }: IInpageProviderWebViewProps, ref: any) => {
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const latestSrcRef = useRef(src);
    latestSrcRef.current = src;
    const iframeWebviewRef = useRef<IWebViewWrapperRef>({
      reload: () => {
        if (iframeRef.current) {
          iframeRef.current.src = 'about:blank';
          setTimeout(() => {
            if (iframeRef.current) {
              iframeRef.current.src = latestSrcRef.current;
            }
          }, 150);
        }
      },
      loadURL: () => {
        // noop
      },
    });

    useImperativeHandle(ref, () => {
      const wrapper = {
        innerRef: iframeWebviewRef.current,
        reload: () => iframeWebviewRef.current?.reload(),
        loadURL: (url: string) => {
          iframeWebviewRef.current?.loadURL(url);
        },
        sendMessageViaInjectedScript: (message: any) => {
          const frameOrigin = getFrameOrigin(latestSrcRef.current);
          if (iframeRef.current?.contentWindow && frameOrigin) {
            try {
              iframeRef.current.contentWindow.postMessage(message, frameOrigin);
            } catch (error) {
              logFrameError('send', error);
            }
          }
        },
      };
      return wrapper as IWebViewRef;
    });

    useEffect(() => {
      const handleMessage = async (event: MessageEvent) => {
        try {
          if (event.source !== iframeRef.current?.contentWindow) return;
          // The frame stays the same window when its page goes elsewhere.
          if (event.origin !== getFrameOrigin(latestSrcRef.current)) return;

          let payload: unknown = event.data;
          if (typeof payload === 'string') {
            try {
              payload = JSON.parse(payload);
            } catch {
              // do nothing
            }
          }

          if (receiveHandler) {
            await receiveHandler(
              {
                data: payload,
              } as any,
              undefined,
            );
          }
        } catch (error) {
          logFrameError('receive', error);
        }
      };

      // The frame posts to the window it is in, which is another window of
      // the page when the app renders the frame there, e.g. a floating one.
      const ownerWindow =
        iframeRef.current?.ownerDocument.defaultView ?? globalThis;
      ownerWindow.addEventListener('message', handleMessage);
      return () => {
        ownerWindow.removeEventListener('message', handleMessage);
      };
    }, [receiveHandler]);

    return (
      <iframe
        ref={iframeRef}
        title="iframe-web"
        src={src}
        frameBorder="0"
        style={{ height: '100%', width: '100%' }}
      />
    );
  },
);
InpageProviderIframe.displayName = 'InpageProviderIframe';

export default InpageProviderIframe;
