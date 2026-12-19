// No-op stub used when LavaMoatRspackPlugin already injects and executes SES
// repairIntrinsics() / hardenIntrinsics() in the runtime prelude, eliminating
// the duplicate ~190 KiB `ses` bundle from initial Web chunks while staying
// inside `@onekeyhq/shared` (no cross-package policy grant needed).
export default function loadSes(): void {
  // Intentionally empty: SES is already initialized by the LavaMoat prelude.
}
