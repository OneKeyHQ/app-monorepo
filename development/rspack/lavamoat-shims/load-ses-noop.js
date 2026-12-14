// No-op stub used when LavaMoatRspackPlugin already injects and executes SES
// repairIntrinsics() / hardenIntrinsics() in the runtime prelude, eliminating
// the duplicate ~190 KiB `ses` bundle from initial Web chunks.
export default function loadSes() {}
