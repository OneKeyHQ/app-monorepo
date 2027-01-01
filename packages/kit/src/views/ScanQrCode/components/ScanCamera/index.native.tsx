import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { useNavigation } from '@react-navigation/native';
import { useIntl } from 'react-intl';
import { AppState } from 'react-native';
import { callback } from 'react-native-nitro-modules';

import { IconButton } from '@onekeyhq/components';
import { ETranslations } from '@onekeyhq/shared/src/locale';
import platformEnv from '@onekeyhq/shared/src/platformEnv';

import type {
  IScanCameraInfo,
  IScanCameraProps,
  IScanCameraRef,
} from './types';
import type { IMultiQrSymbol } from '../../utils/multiQrSymbols';
import type { QrScannerErrorCode } from '@onekeyfe/react-native-qr-scanner';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ParamListBase } from '@react-navigation/routers';

// Mac Catalyst has no scanner camera; image decoding still works there.
const qrScanner = platformEnv.isNativeIOSMacCatalyst
  ? undefined
  : (require('@onekeyfe/react-native-qr-scanner') as typeof import('@onekeyfe/react-native-qr-scanner'));

// Fabric clears removed props with null, which Nitro 0.37.0 rejects.
// Both scanners fall back to the default camera for an unknown ID and
// ignore out-of-bounds focus points. Real focus requests start at ID 1.
const DEFAULT_CAMERA_ID = '';
const IDLE_FOCUS_REQUEST = { id: 0, x: -1, y: -1 };

type ITorchControl = {
  setTorchListener: (
    listener: (
      generation: number,
      available: boolean,
      enabled: boolean,
    ) => void,
  ) => void;
  setTorch: (generation: number, enabled: boolean) => void;
};

const QR_SCANNER_ERROR_CODES: readonly QrScannerErrorCode[] = [
  'permission-denied',
  'no-camera',
  'camera-busy',
  'decoder-unavailable',
  'invalid-image',
  'resource-limit',
];

function toErrorCode(code: string): QrScannerErrorCode {
  return (QR_SCANNER_ERROR_CODES as readonly string[]).includes(code)
    ? (code as QrScannerErrorCode)
    : 'decoder-unavailable';
}

export type { IScanCameraInfo, IScanCameraProps, IScanCameraRef };

type ICameraNavigation = NativeStackNavigationProp<ParamListBase>;
type ICaptureActivity = {
  status: 'idle' | 'active' | 'paused' | 'disposed';
  epoch: number;
};

function CameraTorchButton({
  torchEnabled,
  onPress,
}: {
  torchEnabled: boolean;
  onPress: () => void;
}) {
  const intl = useIntl();
  return (
    <IconButton
      testID="scan-camera-torch"
      role="switch"
      accessibilityLabel={intl.formatMessage({
        id: ETranslations.scan_flashlight__title,
      })}
      aria-checked={torchEnabled}
      position="absolute"
      top="$3"
      left="$3"
      size="small"
      variant="secondary"
      bg={torchEnabled ? '$whiteA12' : '$blackA9'}
      iconProps={{ color: torchEnabled ? '$blackA12' : '$whiteA12' }}
      icon={torchEnabled ? 'FlashSolid' : 'NoFlashOutline'}
      onPress={onPress}
    />
  );
}

function ScreenCameraActivity({
  onActiveChange,
}: {
  onActiveChange: (active: boolean) => void;
}) {
  const navigation = useNavigation<ICameraNavigation>();

  useLayoutEffect(() => {
    const navigations: ICameraNavigation[] = [];
    let current: ICameraNavigation | undefined = navigation;
    while (current) {
      navigations.push(current);
      current = current.getParent<ICameraNavigation | undefined>();
    }

    const transitioningAway = new Map<ICameraNavigation, boolean>();
    const updateActivity = () => {
      onActiveChange(
        navigation.isFocused() &&
          navigations.every((item) => !transitioningAway.get(item)),
      );
    };

    const unsubscribe = navigations.flatMap((item) => [
      item.addListener('transitionStart', ({ data }) => {
        transitioningAway.set(item, data.closing);
        updateActivity();
      }),
      item.addListener('transitionEnd', ({ data }) => {
        transitioningAway.set(item, data.closing);
        updateActivity();
      }),
      item.addListener('gestureCancel', () => {
        transitioningAway.delete(item);
        updateActivity();
      }),
      item.addListener('focus', updateActivity),
      item.addListener('blur', updateActivity),
    ]);
    updateActivity();
    return () => {
      unsubscribe.forEach((removeListener) => removeListener());
    };
  }, [navigation, onActiveChange]);

  return null;
}

export const ScanCamera = forwardRef<IScanCameraRef, IScanCameraProps>(
  function ScanCamera(
    {
      children,
      handleScanResult,
      onFrameSymbols,
      multiSymbol,
      frozen,
      focusRequest,
      onPreviewTap,
      onCameraError,
      onCameraReady,
      cameraId,
      disableNavigationGuard,
      style,
    },
    ref,
  ) {
    const [torchEnabled, setTorchEnabled] = useState<boolean>();
    const [activity, setActivity] = useState<ICaptureActivity>({
      status: disableNavigationGuard ? 'active' : 'idle',
      epoch: 0,
    });
    // Navigation events retire capture before React commits the next view.
    const requestedActivity = useRef(activity);
    const mountedRef = useRef(true);
    const hasOnPreviewTap = typeof onPreviewTap === 'function';
    const hasOnFrameSymbols = typeof onFrameSymbols === 'function';
    const handlers = useRef({
      handleScanResult,
      onFrameSymbols,
      onCameraError,
      onCameraReady,
      onPreviewTap,
    });
    handlers.current = {
      handleScanResult,
      onFrameSymbols,
      onCameraError,
      onCameraReady,
      onPreviewTap,
    };

    const onActiveChange = useCallback((active: boolean) => {
      const current = requestedActivity.current;
      const status = active ? 'active' : 'paused';
      if (
        current.status === 'disposed' ||
        current.status === status ||
        (!active && current.status === 'idle')
      )
        return;
      // A resume needs a fresh view even if React batches away active={false}.
      const next: ICaptureActivity = {
        status,
        epoch: current.epoch + (active && current.status === 'paused' ? 1 : 0),
      };
      requestedActivity.current = next;
      if (!active) setTorchEnabled(undefined);
      setActivity(next);
    }, []);

    const dispose = useCallback(() => {
      const current = requestedActivity.current;
      if (current.status === 'disposed') return;
      const next = { ...current, status: 'disposed' } as const;
      requestedActivity.current = next;
      setActivity(next);
    }, []);

    useLayoutEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    const { epoch } = activity;
    const nativeCapture = useMemo(() => {
      let current: { generation: number; ready: boolean } | undefined;
      let control: ITorchControl | undefined;
      const isCurrent = (generation: number) =>
        mountedRef.current &&
        requestedActivity.current.status === 'active' &&
        requestedActivity.current.epoch === epoch &&
        generation >= (current?.generation ?? 0);
      return {
        // hybridRef already exists on older scanners. Only use methods present
        // on the native view, including when JS and the binary differ.
        hybridRef: callback((view: unknown) => {
          const candidate = view as ITorchControl | undefined;
          if (
            !mountedRef.current ||
            requestedActivity.current.epoch !== epoch ||
            typeof candidate?.setTorchListener !== 'function' ||
            typeof candidate.setTorch !== 'function' ||
            control === candidate
          )
            return;
          control = candidate;
          candidate.setTorchListener((generation, available, enabled) => {
            if (
              control === candidate &&
              isCurrent(generation) &&
              current?.ready &&
              current.generation === generation
            )
              setTorchEnabled(available ? enabled : undefined);
          });
        }),
        setTorch: (enabled: boolean) => {
          if (current?.ready && isCurrent(current.generation)) {
            control?.setTorch(current.generation, enabled);
          }
        },
        acceptsFrame: (generation: number) =>
          isCurrent(generation) &&
          current?.ready &&
          generation === current.generation,
        onReady: callback((generation: number, activeCameraId?: string) => {
          if (!isCurrent(generation)) return;
          if (control && generation !== current?.generation)
            setTorchEnabled(undefined);
          current = { generation, ready: true };
          handlers.current.onCameraReady?.(activeCameraId);
        }),
        onError: callback(
          (code: string, _message: string, generation: number) => {
            if (!isCurrent(generation)) return;
            if (control) setTorchEnabled(undefined);
            current = { generation, ready: false };
            handlers.current.onCameraError?.(toErrorCode(code));
          },
        ),
      };
    }, [epoch]);

    const turnOffTorch = useCallback(
      () => nativeCapture.setTorch(false),
      [nativeCapture],
    );
    useImperativeHandle(ref, () => ({ dispose, turnOffTorch }), [
      dispose,
      turnOffTorch,
    ]);

    useLayoutEffect(() => {
      if (!qrScanner || disableNavigationGuard) return;
      const subscription = AppState.addEventListener('change', (state) => {
        if (state !== 'active') turnOffTorch();
      });
      return () => subscription.remove();
    }, [disableNavigationGuard, turnOffTorch]);

    const isFrozen = frozen === true;
    const frameIdentity = useMemo(() => ({ frozen: isFrozen }), [isFrozen]);
    const committedFrame = useRef<object | undefined>(undefined);
    useLayoutEffect(() => {
      committedFrame.current = frameIdentity.frozen ? undefined : frameIdentity;
      return () => {
        committedFrame.current = undefined;
      };
    }, [frameIdentity]);

    const nativeCallbacks = useMemo(() => {
      const acceptsFrame = (generation: number) =>
        committedFrame.current === frameIdentity &&
        nativeCapture.acceptsFrame(generation);
      return {
        onReady: nativeCapture.onReady,
        onError: nativeCapture.onError,
        onFrameText: callback((text: string, generation: number) => {
          if (acceptsFrame(generation))
            handlers.current.handleScanResult?.(text);
        }),
        ...(hasOnFrameSymbols
          ? {
              onFrameSymbols: callback(
                (symbols: IMultiQrSymbol[], generation: number) => {
                  if (acceptsFrame(generation)) {
                    handlers.current.onFrameSymbols?.({
                      symbols,
                      coordinateSpace: 'view',
                    });
                  }
                },
              ),
            }
          : null),
        ...(hasOnPreviewTap
          ? {
              onPreviewTap: callback((generation: number) => {
                if (acceptsFrame(generation)) handlers.current.onPreviewTap?.();
              }),
            }
          : null),
      };
    }, [frameIdentity, hasOnFrameSymbols, hasOnPreviewTap, nativeCapture]);

    const extraNativeProps = {
      ...(multiSymbol !== undefined ? { multiSymbol } : null),
      ...(frozen !== undefined ? { frozen } : null),
    };

    return (
      <>
        {!disableNavigationGuard && qrScanner ? (
          <ScreenCameraActivity onActiveChange={onActiveChange} />
        ) : null}
        {qrScanner ? (
          <qrScanner.QrScannerView
            style={[{ flex: 1 }, style]}
            key={epoch}
            active={activity.status === 'active'}
            cameraId={cameraId ?? DEFAULT_CAMERA_ID}
            focusRequest={focusRequest ?? IDLE_FOCUS_REQUEST}
            hybridRef={nativeCapture.hybridRef}
            {...extraNativeProps}
            {...nativeCallbacks}
          />
        ) : null}
        {children}
        {!disableNavigationGuard &&
        activity.status === 'active' &&
        !isFrozen &&
        torchEnabled !== undefined ? (
          <CameraTorchButton
            torchEnabled={torchEnabled}
            onPress={() => nativeCapture.setTorch(!torchEnabled)}
          />
        ) : null}
      </>
    );
  },
);
