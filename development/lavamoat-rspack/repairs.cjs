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
      for (const key of considerKeys) {
        if (!globalKeys.has(key) && key in globalThis && typeof win[key] !== 'undefined') {
          try {
            globalRef[key] = globalRef[key];
          } catch {}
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
  const sanitizeEventRef = (
    value,
    realGlobal,
    packageCompartmentGlobal,
    hasDocumentGrant,
  ) => {
    if (isHostWindow(value, realGlobal)) {
      return packageCompartmentGlobal;
    }
    if (!hasDocumentGrant && isDomObject(value, realGlobal)) {
      return packageCompartmentGlobal;
    }
    return value;
  };
  const sourceProxyCacheByGlobal = new WeakMap();
  const getSafeSourceRef = (
    val,
    target,
    realGlobal,
    packageCompartmentGlobal,
    hasDocumentGrant,
  ) => {
    if (val === null || (typeof val !== 'object' && typeof val !== 'function')) {
      return val;
    }
    if (isHostWindow(val, realGlobal)) {
      return packageCompartmentGlobal;
    }
    if (!(target instanceof MessageEvent)) {
      return sanitizeEventRef(
        val,
        realGlobal,
        packageCompartmentGlobal,
        hasDocumentGrant,
      );
    }
    try {
      if (!hasDocumentGrant && isDomObject(val, realGlobal)) {
        return packageCompartmentGlobal;
      }
    } catch {
      // Cross-origin WindowProxy throws SecurityError on DOM property probes.
    }
    let cache = sourceProxyCacheByGlobal.get(packageCompartmentGlobal);
    if (!cache) {
      cache = new WeakMap();
      sourceProxyCacheByGlobal.set(packageCompartmentGlobal, cache);
    }
    const existing = cache.get(val);
    if (existing) {
      return existing;
    }
    const sourceProxy = new Proxy(
      {},
      {
        get(_unused, prop) {
          if (
            prop === 'top' ||
            prop === 'parent' ||
            prop === 'opener' ||
            prop === 'frames' ||
            prop === 'document' ||
            prop === 'frameElement'
          ) {
            return undefined;
          }
          if (prop === 'self' || prop === 'window') {
            return sourceProxy;
          }
          if (prop === 'postMessage') {
            if (typeof val.postMessage !== 'function') {
              return undefined;
            }
            return function postMessage(message, targetOrigin, transfer) {
              if (arguments.length >= 3) {
                val.postMessage(message, targetOrigin, transfer);
              } else {
                val.postMessage(message, targetOrigin);
              }
            };
          }
          if (prop === 'closed') {
            return Boolean(val.closed);
          }
          if (prop === 'length') {
            return typeof val.length === 'number' ? val.length : 0;
          }
          return undefined;
        },
        set() {
          return false;
        },
      },
    );
    cache.set(val, sourceProxy);
    return sourceProxy;
  };
  const NATIVE_EVENT_METHODS = new Set([
    'preventDefault',
    'stopPropagation',
    'stopImmediatePropagation',
    'initEvent',
    'initCustomEvent',
    'initMessageEvent',
    'initUIEvent',
    'initMouseEvent',
    'initKeyboardEvent',
    'initCompositionEvent',
    'getModifierState',
  ]);
  const wrapEventForCompartment = (
    event,
    realGlobal,
    packageCompartmentGlobal,
    hasDocumentGrant,
  ) => {
    if (typeof event !== 'object' || event === null) {
      return event;
    }
    const proxy = new Proxy(event, {
      get(target, prop, receiver) {
        if (
          prop === 'target' ||
          prop === 'currentTarget' ||
          prop === 'srcElement' ||
          prop === 'relatedTarget' ||
          prop === 'view'
        ) {
          const val = Reflect.get(target, prop, target);
          return sanitizeEventRef(
            val,
            realGlobal,
            packageCompartmentGlobal,
            hasDocumentGrant,
          );
        }
        if (prop === 'source') {
          const val =
            rawSourceGetter && target instanceof MessageEvent
              ? rawSourceGetter(target)
              : Reflect.get(target, prop, target);
          return getSafeSourceRef(
            val,
            target,
            realGlobal,
            packageCompartmentGlobal,
            hasDocumentGrant,
          );
        }
        if (prop === 'composedPath') {
          const fn = Reflect.get(target, prop, target);
          if (typeof fn === 'function') {
            return () =>
              fn
                .call(target)
                .map((entry) =>
                  sanitizeEventRef(
                    entry,
                    realGlobal,
                    packageCompartmentGlobal,
                    hasDocumentGrant,
                  ),
                );
          }
          return fn;
        }
        const val = Reflect.get(target, prop, target);
        if (typeof val === 'function') {
          if (typeof prop === 'string' && NATIVE_EVENT_METHODS.has(prop)) {
            return (...args) => {
              const res = val.apply(target, args);
              if (res === target) {
                return proxy;
              }
              return sanitizeEventRef(
                res,
                realGlobal,
                packageCompartmentGlobal,
                hasDocumentGrant,
              );
            };
          }
          return (...args) => {
            const res = val.apply(receiver, args);
            if (res === target) {
              return proxy;
            }
            return sanitizeEventRef(
              res,
              realGlobal,
              packageCompartmentGlobal,
              hasDocumentGrant,
            );
          };
        }
        return val === target ? proxy : val;
      },
      set(target, prop, value) {
        return Reflect.set(target, prop, value, target);
      },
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
        const capture = getCaptureFlag(options);
        const bucket = getListenerBucket(
          packageCompartmentGlobal,
          eventType,
          listener,
          true,
        );
        let wrappedListener = bucket.get(capture);
        if (!wrappedListener) {
          const isOnce = Boolean(
            typeof options === 'object' && options !== null && options.once,
          );
          wrappedListener = (event) => {
            if (isOnce) {
              bucket.delete(capture);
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
          bucket.set(capture, wrappedListener);
        }
        return originalListener.call(realGlobal, type, wrappedListener, options);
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
        const wrappedListener = bucket && bucket.get(capture);
        if (wrappedListener) {
          bucket.delete(capture);
          return originalRemove.call(realGlobal, type, wrappedListener, options);
        }
      }
      return originalRemove.call(packageCompartmentGlobal, type, listener, options);
    };
  };
})();
`;

const REPAIRS = [
  { target: ['event'], source: EVENT_SETTER_REPAIR },
  { target: ['globalThis'], source: GLOBAL_THIS_REPAIR },
  {
    target: ['MessageEvent', 'addEventListener', 'removeEventListener'],
    source: MESSAGE_EVENT_REPAIR,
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
