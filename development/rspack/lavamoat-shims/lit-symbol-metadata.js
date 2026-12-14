// Warm up Symbol.metadata between SES repairIntrinsics() and hardenIntrinsics()
// so lazy-loaded Lit (@lit/reactive-element via Reown AppKit / WalletConnect)
// does not throw "Cannot add property metadata, object is not extensible" on
// browsers without native Symbol.metadata support.
try {
  if (typeof Symbol === 'function' && Symbol.metadata === undefined) {
    Symbol.metadata = Symbol('metadata');
  }
} catch {
  // Best-effort: a failed warm-up must never block runtime startup.
}
