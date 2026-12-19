'use strict';

// Browser/worker endowment repairs adapted from @lavamoat/webpack runtime repairs
// so @onekeyhq/lavamoat-rspack stays self-contained without depending on @lavamoat/webpack.

const EVENT_SETTER_REPAIR = `
if ('event' in globalThis) {
  globalThis.event = undefined;
}
`;

const GLOBAL_THIS_REPAIR = `
(function () {
  const { getOwnPropertyNames } = Object;
  function getPrototypeChain(value) {
    const protoChain = [];
    let current = value;
    while (current && (typeof current === 'object' || typeof current === 'function')) {
      protoChain.push(current);
      current = Reflect.getPrototypeOf(current);
    }
    return protoChain;
  }
  function elevateSecretPrototype(globalRef) {
    if (
      'window' in globalRef &&
      typeof globalRef.window === 'object' &&
      globalRef !== globalRef.window
    ) {
      const win = globalRef.window;
      const windowProtoChain = getPrototypeChain(win);
      const globalProtoChain = getPrototypeChain(globalRef);
      windowProtoChain.pop();
      const considerKeys = windowProtoChain.flatMap((proto) => getOwnPropertyNames(proto));
      const globalKeys = new Set(globalProtoChain.flatMap((proto) => getOwnPropertyNames(proto)));
      const warn = typeof console === 'object' && console.warn ? console.warn : null;
      let loggedFailure = false;
      for (const key of considerKeys) {
        if (!globalKeys.has(key) && key in globalThis && typeof win[key] !== 'undefined') {
          const desc = Object.getOwnPropertyDescriptor(globalRef, key);
          if (desc && desc.writable === false && !desc.set) {
            continue;
          }
          try {
            globalRef[key] = globalRef[key];
          } catch (err) {
            if (warn && !loggedFailure) {
              loggedFailure = true;
              warn('LavaMoat globalThis repair skipped property:', err && err.name ? err.name : 'Error');
            }
          }
        }
      }
    }
    return globalRef;
  }
  elevateSecretPrototype(globalThis);
})();
`;

const MESSAGE_EVENT_REPAIR = `
(function () {
  if (typeof MessageEvent === 'undefined' || !MessageEvent.prototype) {
    return;
  }
  const { defineProperty } = Object;
  const { call } = Function.prototype;
  const messageToGlobalMap = new WeakMap();
  const theRealGlobalThis = globalThis;
  const mep = MessageEvent.prototype;
  const lastResortGlobal = new Compartment().globalThis;
  const original = Object.getOwnPropertyDescriptor(mep, 'source');
  const rawSourceGetter =
    original && original.get ? call.bind(original.get) : null;
  if (rawSourceGetter) {
    defineProperty(mep, 'source', {
      ...original,
      get() {
        const w = rawSourceGetter(this);
        if (w === theRealGlobalThis || w === theRealGlobalThis.window) {
          return messageToGlobalMap.get(this) || lastResortGlobal;
        }
        return w;
      },
    });
  }
  exports.MessageEvent = (endowments, _realGlobal, packageCompartmentGlobal) => {
    const originalConstructor = endowments.MessageEvent;
    if (!originalConstructor) return;
    endowments.MessageEvent = function MessageEvent(type, eventInitDict) {
      const nestedResult = new originalConstructor(type, eventInitDict);
      messageToGlobalMap.set(nestedResult, packageCompartmentGlobal);
      return nestedResult;
    };
    endowments.MessageEvent.prototype = originalConstructor.prototype;
  };
  const listenerMapsByGlobal = new WeakMap();
  const getCaptureFlag = (options) =>
    Boolean(typeof options === 'boolean' ? options : options && options.capture);
  const getListenerBucket = (compartmentGlobal, type, listener, createIfMissing) => {
    let byType = listenerMapsByGlobal.get(compartmentGlobal);
    if (!byType) {
      if (!createIfMissing) return undefined;
      byType = new Map();
      listenerMapsByGlobal.set(compartmentGlobal, byType);
    }
    let byListener = byType.get(type);
    if (!byListener) {
      if (!createIfMissing) return undefined;
      byListener = new WeakMap();
      byType.set(type, byListener);
    }
    let byCapture = byListener.get(listener);
    if (!byCapture) {
      if (!createIfMissing) return undefined;
      byCapture = new Map();
      byListener.set(listener, byCapture);
    }
    return byCapture;
  };
  const isHostWindow = (value, realGlobal) =>
    value === realGlobal || (realGlobal.window && value === realGlobal.window);
  const isDomObject = (value, realGlobal) => {
    if (typeof value !== 'object' || value === null) return false;
    if (typeof realGlobal.Node === 'function' && value instanceof realGlobal.Node) {
      return true;
    }
    return 'ownerDocument' in value || 'defaultView' in value;
  };
  const sourceProxyCacheByGlobal = new WeakMap();
  const BLOCKED_SOURCE_PROPS = new Set(['top', 'parent', 'opener', 'frames', 'document', 'frameElement']);
  const SANITIZED_EVENT_PROPS = new Set(['target', 'currentTarget', 'srcElement', 'relatedTarget', 'view']);
  const CAPTURED_NATIVE_METHODS = new Map();
  const captureProtoMethods = (ctor, names) => {
    const proto = ctor && ctor.prototype;
    if (!proto) return;
    for (const name of names) {
      if (!CAPTURED_NATIVE_METHODS.has(name) && typeof proto[name] === 'function') {
        CAPTURED_NATIVE_METHODS.set(name, proto[name]);
      }
    }
  };
  captureProtoMethods(
    theRealGlobalThis.Event || (typeof Event === 'function' ? Event : null),
    ['preventDefault', 'stopPropagation', 'stopImmediatePropagation', 'composedPath', 'initEvent'],
  );
  captureProtoMethods(theRealGlobalThis.CustomEvent, ['initCustomEvent']);
  captureProtoMethods(
    theRealGlobalThis.MessageEvent || (typeof MessageEvent === 'function' ? MessageEvent : null),
    ['initMessageEvent'],
  );
  captureProtoMethods(theRealGlobalThis.UIEvent, ['initUIEvent']);
  captureProtoMethods(theRealGlobalThis.MouseEvent, ['initMouseEvent', 'getModifierState']);
  captureProtoMethods(theRealGlobalThis.KeyboardEvent, ['initKeyboardEvent', 'getModifierState']);
  captureProtoMethods(theRealGlobalThis.CompositionEvent, ['initCompositionEvent']);
  const abortSignalCtor =
    theRealGlobalThis.AbortSignal ||
    (typeof AbortSignal === 'function' ? AbortSignal : null);
  const abortSignalProto = abortSignalCtor && abortSignalCtor.prototype;
  const rawSignalAbortedDesc = abortSignalProto
    ? Object.getOwnPropertyDescriptor(abortSignalProto, 'aborted')
    : null;
  const rawSignalAbortedGetter =
    rawSignalAbortedDesc && rawSignalAbortedDesc.get ? call.bind(rawSignalAbortedDesc.get) : null;
  const isNativeSignalAborted = (signal) => {
    if (!signal || typeof signal !== 'object') return false;
    if (rawSignalAbortedGetter) {
      try {
        return Boolean(rawSignalAbortedGetter(signal));
      } catch {
        return false;
      }
    }
    return Boolean(signal.aborted);
  };
  const getSafeSourceRef = (val, target, realGlobal, pkgGlobal, hasDoc) => {
    if (val === null || (typeof val !== 'object' && typeof val !== 'function')) return val;
    if (isHostWindow(val, realGlobal)) return pkgGlobal;
    if (hasDoc) return val;
    if (!(target instanceof MessageEvent)) return isDomObject(val, realGlobal) ? pkgGlobal : val;
    try {
      if (isDomObject(val, realGlobal)) return pkgGlobal;
    } catch {}
    let cache = sourceProxyCacheByGlobal.get(pkgGlobal);
    if (!cache) {
      cache = new WeakMap();
      sourceProxyCacheByGlobal.set(pkgGlobal, cache);
    }
    const existing = cache.get(val);
    if (existing) return existing;
    const sourceProxy = new Proxy({}, {
      get(_unused, prop) {
        if (BLOCKED_SOURCE_PROPS.has(prop)) return undefined;
        if (prop === 'self' || prop === 'window') return sourceProxy;
        try {
          if (prop === 'postMessage') {
            if (typeof val.postMessage !== 'function') return undefined;
            return function postMessage(message, targetOrigin, transfer) {
              try {
                if (arguments.length >= 3) {
                  val.postMessage(message, targetOrigin, transfer);
                } else {
                  val.postMessage(message, targetOrigin);
                }
              } catch {
                throw new theRealGlobalThis.Error('MessageEvent.source.postMessage failed');
              }
            };
          }
          if (prop === 'closed') return Boolean(val.closed);
          if (prop === 'length') {
            const len = val.length;
            return typeof len === 'number' ? len : 0;
          }
        } catch {
          throw new theRealGlobalThis.Error('Blocked cross-realm MessageEvent.source access');
        }
        return undefined;
      },
      set: () => false,
    });
    cache.set(val, sourceProxy);
    return sourceProxy;
  };
  const wrapEventForCompartment = (event, realGlobal, pkgGlobal, hasDoc) => {
    if (typeof event !== 'object' || event === null) return event;
    const sanitize = (v) =>
      isHostWindow(v, realGlobal) || (!hasDoc && isDomObject(v, realGlobal)) ? pkgGlobal : v;
    const proxy = new Proxy(event, {
      get(target, prop, receiver) {
        if (SANITIZED_EVENT_PROPS.has(prop)) return sanitize(Reflect.get(target, prop, target));
        if (prop === 'source') {
          const val = rawSourceGetter && target instanceof MessageEvent
            ? rawSourceGetter(target)
            : Reflect.get(target, prop, target);
          return getSafeSourceRef(val, target, realGlobal, pkgGlobal, hasDoc);
        }
        const val = Reflect.get(target, prop, target);
        const nativeMethod =
          typeof prop === 'string' ? CAPTURED_NATIVE_METHODS.get(prop) : undefined;
        if (prop === 'composedPath' && typeof val === 'function') {
          const isCapturedNative = Boolean(nativeMethod && val === nativeMethod);
          const fn = isCapturedNative ? nativeMethod : val;
          const thisArg = isCapturedNative ? target : receiver;
          return () => {
            const pathList = fn.call(thisArg);
            return Array.isArray(pathList) ? pathList.map(sanitize) : sanitize(pathList);
          };
        }
        if (typeof val === 'function') {
          const isCapturedNative = Boolean(nativeMethod && val === nativeMethod);
          const fn = isCapturedNative ? nativeMethod : val;
          const thisArg = isCapturedNative ? target : receiver;
          return (...args) => {
            const res = fn.apply(thisArg, args);
            return res === target ? proxy : sanitize(res);
          };
        }
        return val === target ? proxy : val;
      },
      set: (target, prop, value) => Reflect.set(target, prop, value, target),
    });
    return proxy;
  };
  exports.addEventListener = (
    endowments,
    realGlobal,
    packageCompartmentGlobal,
    repairContext,
  ) => {
    const originalListener = endowments.addEventListener;
    if (!originalListener) return;
    const hasDocumentGrant = Boolean(
      repairContext ? repairContext.hasDocumentGrant : endowments.document,
    );
    endowments.addEventListener = (type, listener, options) => {
      if (
        typeof listener === 'function' ||
        (typeof listener === 'object' && listener !== null)
      ) {
        const eventType = String(type);
        const isObjOpts = typeof options === 'object' && options !== null;
        const capture = Boolean(isObjOpts ? options.capture : options);
        const isOnce = Boolean(isObjOpts && options.once);
        const signal = isObjOpts ? options.signal : undefined;
        const normalizedOptions = isObjOpts
          ? {
              capture,
              once: isOnce,
              ...(options.passive !== undefined ? { passive: Boolean(options.passive) } : {}),
              ...(signal !== undefined ? { signal } : {}),
            }
          : capture;
        const bucket = getListenerBucket(
          packageCompartmentGlobal,
          eventType,
          listener,
          true,
        );
        const existingEntry = bucket.get(capture);
        let entry = existingEntry;
        const created = !entry;
        if (!entry) {
          const newEntry = { wrapper: null, cleanupAbort: null };
          newEntry.wrapper = (event) => {
            if (isOnce) {
              if (bucket.get(capture) === newEntry) {
                bucket.delete(capture);
              }
              if (newEntry.cleanupAbort) {
                newEntry.cleanupAbort();
                newEntry.cleanupAbort = null;
              }
            }
            const safeEvent = wrapEventForCompartment(
              event,
              realGlobal,
              packageCompartmentGlobal,
              hasDocumentGrant,
            );
            if (typeof listener === 'function') {
              return listener.call(packageCompartmentGlobal, safeEvent);
            }
            if (typeof listener.handleEvent === 'function') {
              return listener.handleEvent(safeEvent);
            }
            return undefined;
          };
          entry = newEntry;
        }
        const res = originalListener.call(
          realGlobal,
          type,
          entry.wrapper,
          normalizedOptions,
        );
        if (created && !isNativeSignalAborted(signal)) {
          bucket.set(capture, entry);
          if (signal && typeof signal.addEventListener === 'function') {
            const onAbort = () => {
              if (bucket.get(capture) === entry) {
                bucket.delete(capture);
              }
              entry.cleanupAbort = null;
            };
            signal.addEventListener('abort', onAbort, { once: true });
            entry.cleanupAbort = () => {
              if (typeof signal.removeEventListener === 'function') {
                signal.removeEventListener('abort', onAbort);
              }
            };
          }
        }
        return res;
      }
      return originalListener.call(packageCompartmentGlobal, type, listener, options);
    };
  };
  exports.removeEventListener = (endowments, realGlobal, packageCompartmentGlobal) => {
    const originalRemove = endowments.removeEventListener;
    if (!originalRemove) return;
    endowments.removeEventListener = (type, listener, options) => {
      if (
        typeof listener === 'function' ||
        (typeof listener === 'object' && listener !== null)
      ) {
        const eventType = String(type);
        const capture = getCaptureFlag(options);
        const bucket = getListenerBucket(
          packageCompartmentGlobal,
          eventType,
          listener,
          false,
        );
        const entry = bucket && bucket.get(capture);
        if (entry) {
          bucket.delete(capture);
          if (entry.cleanupAbort) {
            entry.cleanupAbort();
            entry.cleanupAbort = null;
          }
          return originalRemove.call(realGlobal, type, entry.wrapper, options);
        }
      }
      return originalRemove.call(packageCompartmentGlobal, type, listener, options);
    };
  };
})();
`;

const TIMER_CALLBACK_REPAIR = `
(() => {
  const { Object, Reflect, Set, TypeError, WeakMap } = globalThis;
  const compartmentTimers = new WeakMap();

  function getOwnedTimers(packageCompartmentGlobal, create) {
    let owned = compartmentTimers.get(packageCompartmentGlobal);
    if (!owned && create) {
      owned = new Set();
      compartmentTimers.set(packageCompartmentGlobal, owned);
    }
    return owned;
  }

  function hasCallableWrapperProperty(value) {
    return (
      value !== null &&
      typeof value === 'object' &&
      (typeof value.apply === 'function' ||
        typeof value.call === 'function' ||
        typeof value.bind === 'function')
    );
  }

  function installWrappedCallable(endowments, key, wrappedFn) {
    const current = endowments[key];
    if (typeof current === 'function') {
      endowments[key] = wrappedFn;
      return;
    }
    if (!hasCallableWrapperProperty(current)) {
      return;
    }
    // Preserve least-privilege nested-path object grants (e.g. RxJS
    // setTimeout.apply / setInterval.apply) by wrapping only the granted
    // Function.prototype methods on a fresh object.
    const next = Object.assign({}, current);
    if (typeof current.apply === 'function') {
      next.apply = function compartmentTimerApply(thisArg, argArray) {
        return Reflect.apply(wrappedFn, thisArg, argArray || []);
      };
    }
    if (typeof current.call === 'function') {
      next.call = function compartmentTimerCall(thisArg, ...args) {
        return Reflect.apply(wrappedFn, thisArg, args);
      };
    }
    if (typeof current.bind === 'function') {
      next.bind = function compartmentTimerBind(thisArg, ...boundArgs) {
        return (...callArgs) =>
          Reflect.apply(wrappedFn, thisArg, [...boundArgs, ...callArgs]);
      };
    }
    endowments[key] = next;
  }

  function wrapTimerMethod(timerName, isOneShot) {
    return (endowments, realGlobal, packageCompartmentGlobal) => {
      const current = endowments[timerName];
      const originalTimer =
        typeof current === 'function' ? current : realGlobal[timerName];
      if (
        typeof originalTimer !== 'function' ||
        (typeof current !== 'function' && !hasCallableWrapperProperty(current))
      ) {
        return;
      }
      const wrappedTimer = function compartmentTimer(callback, delay, ...args) {
        if (typeof callback !== 'function') {
          throw new TypeError(
            'LavaMoatRspackPlugin: ' + timerName + ' only accepts function callbacks inside a compartment.',
          );
        }
        const owned = getOwnedTimers(packageCompartmentGlobal, true);
        let timerId;
        let settled = false;
        const wrappedCallback = (...cbArgs) => {
          if (isOneShot) {
            settled = true;
            if (timerId !== undefined) {
              owned.delete(timerId);
            }
          }
          return Reflect.apply(callback, packageCompartmentGlobal, cbArgs);
        };
        timerId = Reflect.apply(originalTimer, realGlobal, [
          wrappedCallback,
          delay,
          ...args,
        ]);
        if (!settled && timerId !== undefined) {
          owned.add(timerId);
        }
        return timerId;
      };
      installWrappedCallable(endowments, timerName, wrappedTimer);
    };
  }

  function wrapClearTimerMethod(clearName) {
    return (endowments, realGlobal, packageCompartmentGlobal) => {
      const current = endowments[clearName];
      const originalClear =
        typeof current === 'function' ? current : realGlobal[clearName];
      if (
        typeof originalClear !== 'function' ||
        (typeof current !== 'function' && !hasCallableWrapperProperty(current))
      ) {
        return;
      }
      const wrappedClear = function compartmentClearTimer(timerId) {
        const owned = getOwnedTimers(packageCompartmentGlobal, false);
        if (!owned || !owned.has(timerId)) {
          return undefined;
        }
        owned.delete(timerId);
        return Reflect.apply(originalClear, realGlobal, [timerId]);
      };
      installWrappedCallable(endowments, clearName, wrappedClear);
    };
  }

  exports.setTimeout = wrapTimerMethod('setTimeout', true);
  exports.setInterval = wrapTimerMethod('setInterval', false);
  exports.clearTimeout = wrapClearTimerMethod('clearTimeout');
  exports.clearInterval = wrapClearTimerMethod('clearInterval');
})();
`;

const REPAIRS = [
  { target: ['event'], source: EVENT_SETTER_REPAIR },
  { target: ['globalThis'], source: GLOBAL_THIS_REPAIR },
  {
    target: ['MessageEvent', 'addEventListener', 'removeEventListener'],
    source: MESSAGE_EVENT_REPAIR,
  },
  {
    target: ['setTimeout', 'setInterval', 'clearTimeout', 'clearInterval'],
    source: TIMER_CALLBACK_REPAIR,
  },
];

function buildRepairs(policy, skipRepairs) {
  const repairsAvailable =
    Array.isArray(skipRepairs) && skipRepairs.length > 0
      ? REPAIRS.filter(
          (repair) =>
            !repair.target.some((target) => skipRepairs.includes(target)),
        )
      : REPAIRS;

  const allGlobalsInvolved = new Set(['globalThis']);
  for (const resource of Object.values(policy?.resources || {})) {
    if (resource?.globals) {
      for (const globalKey of Object.keys(resource.globals)) {
        allGlobalsInvolved.add(globalKey.split('.')[0]);
      }
    }
  }

  return repairsAvailable
    .filter((repair) =>
      repair.target.some((target) => allGlobalsInvolved.has(target)),
    )
    .map((repair) => repair.source)
    .join(';\n;');
}

module.exports = {
  buildRepairs,
};
