import { NativeEventEmitter, NativeModules } from 'react-native';

import { OneKeyLocalError } from '../../errors';
import platformEnv from '../../platformEnv';
import { travelModeManager } from '../../travelMode';

import type {
  IFloatingChartInstrument,
  IFloatingChartModule,
  IFloatingChartState,
} from './types';

type IOneKeyFloatingChartNativeModule = {
  addListener: (eventName: string) => void;
  removeListeners: (count: number) => void;
  isSupported?: boolean;
  // Android only: iOS needs no permission for a picture in picture.
  hasPermission?: () => Promise<boolean>;
  requestPermission?: () => Promise<boolean>;
  open: (config: string) => Promise<void>;
  update: (appearance: string) => Promise<void>;
  close: () => Promise<void>;
};

const STATE_EVENT = 'OneKeyFloatingChartStateChange';
const RESTORE_EVENT = 'OneKeyFloatingChartRestore';

const CLOSED_STATE: IFloatingChartState = { isOpen: false };

// The window cannot outlive this runtime, so it starts out closed.
let state = CLOSED_STATE;
// What the window was last given to show. Its own state names the coin only.
let givenInstrument: IFloatingChartInstrument | undefined;
let isListening = false;
const stateListeners = new Set<() => void>();
const restoreListeners = new Set<(coin: string) => void>();
// Returning can be what brings up the UI that listens: Android tears it down
// when the user leaves the app with the back button.
let pendingRestore: string | undefined;

// Older binaries may receive the same JS update without having the module.
function getAnyRuntimeNativeModule() {
  return NativeModules.OneKeyFloatingChart as
    | IOneKeyFloatingChartNativeModule
    | undefined;
}

function getNativeModule() {
  // The UI runtime opens the window and hears from it.
  if (platformEnv.isNativeBackgroundThread) return undefined;
  return getAnyRuntimeNativeModule();
}

// The window carries the wallet's name outside the app, which Travel Mode
// hides, also while the app restarts into it or out of it.
function isHiddenByTravelMode() {
  return (
    travelModeManager.isMaskingDataSync() ||
    !['active', 'inactive'].includes(travelModeManager.getRuntimeStateSync())
  );
}

function listen(nativeModule: IOneKeyFloatingChartNativeModule) {
  if (isListening) return;
  isListening = true;
  const emitter = new NativeEventEmitter<{
    [STATE_EVENT]: [IFloatingChartState];
    [RESTORE_EVENT]: [{ coin: string }];
  }>(nativeModule);
  emitter.addListener(STATE_EVENT, (event) => {
    state = event.isOpen
      ? {
          isOpen: true,
          coin: event.coin,
          // The window shows the interval it was last given, also while a
          // move to another coin is still on its way to it.
          interval: givenInstrument?.interval,
        }
      : CLOSED_STATE;
    stateListeners.forEach((listener) => listener());
  });
  emitter.addListener(RESTORE_EVENT, ({ coin }) => {
    if (!restoreListeners.size) pendingRestore = coin;
    restoreListeners.forEach((listener) => listener(coin));
  });
}

const floatingChart: IFloatingChartModule = {
  isSupported: () =>
    Boolean(getNativeModule()?.isSupported) && !isHiddenByTravelMode(),
  async hasPermission() {
    const nativeModule = getNativeModule();
    return (await nativeModule?.hasPermission?.()) ?? Boolean(nativeModule);
  },
  async requestPermission() {
    const nativeModule = getNativeModule();
    return (await nativeModule?.requestPermission?.()) ?? Boolean(nativeModule);
  },
  async open(instrument, appearance) {
    const nativeModule = getNativeModule();
    if (!nativeModule || !floatingChart.isSupported()) {
      throw new OneKeyLocalError('The floating chart is unavailable');
    }
    listen(nativeModule);
    // Ahead of the call: the window tells its state before the call answers.
    givenInstrument = instrument;
    await nativeModule.open(JSON.stringify({ instrument, appearance }));
  },
  async update(appearance) {
    await getNativeModule()?.update(JSON.stringify(appearance));
  },
  // Answers once the window has gone. Either runtime: Travel Mode closes it
  // from the background one.
  async close() {
    await getAnyRuntimeNativeModule()?.close();
  },
  getState: () => state,
  subscribe(listener) {
    stateListeners.add(listener);
    return () => stateListeners.delete(listener);
  },
  onRestore(listener) {
    restoreListeners.add(listener);
    if (pendingRestore !== undefined) {
      const coin = pendingRestore;
      pendingRestore = undefined;
      listener(coin);
    }
    return () => restoreListeners.delete(listener);
  },
};

export default floatingChart;
