/* eslint-disable onekey/no-raw-error -- standalone pre-harden intrinsic shim */
// Self-contained Web intrinsic polyfills executed between SES repairIntrinsics()
// and hardenIntrinsics() so browsers without native ES2023 Array/String/Promise/Object
// methods (e.g. Chrome 109 missing Array.prototype.toSorted / toReversed) have them
// installed before prototypes are frozen, preventing packages/shared/src/polyfills/webIntrinsics.js
// from throwing on frozen prototypes at startup.
if (typeof Array.prototype.flatMap !== 'function') {
  Object.defineProperty(Array.prototype, 'flatMap', {
    configurable: true,
    writable: true,
    value(callback, thisArg) {
      if (this === null || this === undefined) {
        throw new TypeError(
          'Array.prototype.flatMap called on null or undefined',
        );
      }
      const list = Object(this);
      const len = list.length >>> 0;
      const out = [];
      for (let i = 0; i < len; i += 1) {
        if (i in list) {
          const mapped = callback.call(thisArg, list[i], i, list);
          if (Array.isArray(mapped)) {
            for (let j = 0; j < mapped.length; j += 1) {
              if (j in mapped) {
                out.push(mapped[j]);
              }
            }
          } else {
            out.push(mapped);
          }
        }
      }
      return out;
    },
  });
}

if (typeof Array.prototype.at !== 'function') {
  Object.defineProperty(Array.prototype, 'at', {
    configurable: true,
    writable: true,
    value(index) {
      const length = this.length >>> 0;
      const numericIndex = Number(index);
      if (!Number.isFinite(numericIndex)) {
        return undefined;
      }
      const integerIndex = Math.trunc(numericIndex);
      const relativeIndex =
        integerIndex < 0 ? length + integerIndex : integerIndex;
      return relativeIndex >= 0 && relativeIndex < length
        ? this[relativeIndex]
        : undefined;
    },
  });
}

if (typeof String.prototype.replaceAll !== 'function') {
  Object.defineProperty(String.prototype, 'replaceAll', {
    configurable: true,
    writable: true,
    value(searchValue, replacement) {
      const value = String(this);
      if (searchValue instanceof RegExp) {
        if (!searchValue.global) {
          throw new TypeError(
            'replaceAll requires a global regular expression',
          );
        }
        return value.replace(searchValue, replacement);
      }
      const escapedSearchValue = String(searchValue).replace(
        /[.*+?^${}()|[\]\\]/g,
        '\\$&',
      );
      return value.replace(new RegExp(escapedSearchValue, 'g'), replacement);
    },
  });
}

if (typeof Promise.allSettled !== 'function') {
  Object.defineProperty(Promise, 'allSettled', {
    configurable: true,
    writable: true,
    value(iterable) {
      return Promise.all(
        Array.from(iterable, (item) =>
          Promise.resolve(item).then(
            (value) => ({ status: 'fulfilled', value }),
            (reason) => ({ status: 'rejected', reason }),
          ),
        ),
      );
    },
  });
}

if (typeof Object.fromEntries !== 'function') {
  Object.defineProperty(Object, 'fromEntries', {
    configurable: true,
    writable: true,
    value(iterable) {
      const result = {};
      Array.from(iterable).forEach(([key, value]) => {
        Object.defineProperty(result, key, {
          configurable: true,
          enumerable: true,
          value,
          writable: true,
        });
      });
      return result;
    },
  });
}

if (typeof Array.prototype.toSorted !== 'function') {
  Object.defineProperty(Array.prototype, 'toSorted', {
    configurable: true,
    writable: true,
    value(compareFn) {
      if (this === null || this === undefined) {
        throw new TypeError(
          'Array.prototype.toSorted called on null or undefined',
        );
      }
      const items = Array.prototype.slice.call(this);
      return Reflect.apply(Array.prototype.sort, items, [compareFn]);
    },
  });
}

if (typeof Array.prototype.toReversed !== 'function') {
  Object.defineProperty(Array.prototype, 'toReversed', {
    configurable: true,
    writable: true,
    value() {
      if (this === null || this === undefined) {
        throw new TypeError(
          'Array.prototype.toReversed called on null or undefined',
        );
      }
      const items = Array.prototype.slice.call(this);
      return Reflect.apply(Array.prototype.reverse, items, []);
    },
  });
}
