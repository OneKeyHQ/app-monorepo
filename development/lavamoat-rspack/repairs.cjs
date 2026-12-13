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
  const NATIVE_EVENT_METHODS = new Set([
    'preventDefault', 'stopPropagation', 'stopImmediatePropagation',
    'initEvent', 'initCustomEvent', 'initMessageEvent', 'initUIEvent',
    'initMouseEvent', 'initKeyboardEvent', 'initCompositionEvent', 'getModifierState',
  ]);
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
        if (prop === 'composedPath' && typeof val === 'function') {
          return () => val.call(target).map(sanitize);
        }
        if (typeof val === 'function') {
          const thisArg = typeof prop === 'string' && NATIVE_EVENT_METHODS.has(prop) ? target : receiver;
          return (...args) => {
            const res = val.apply(thisArg, args);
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
        const capture = getCaptureFlag(options);
        const bucket = getListenerBucket(
          packageCompartmentGlobal,
          eventType,
          listener,
          true,
        );
        const signal =
          typeof options === 'object' && options !== null
            ? options.signal
            : undefined;
        const isAborted = Boolean(signal && signal.aborted);
        if (isAborted) {
          return originalListener.call(realGlobal, type, listener, options);
        }
        let wrappedListener = bucket.get(capture);
        const created = !wrappedListener;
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
        }
        const res = originalListener.call(realGlobal, type, wrappedListener, options);
        if (created) {
          bucket.set(capture, wrappedListener);
          if (signal && typeof signal.addEventListener === 'function') {
            const currentWrapper = wrappedListener;
            signal.addEventListener(
              'abort',
              () => {
                if (bucket.get(capture) === currentWrapper) {
                  bucket.delete(capture);
                }
              },
              { once: true },
            );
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
