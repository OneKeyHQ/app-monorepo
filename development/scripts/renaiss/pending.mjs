import { createHash, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const folder = join(homedir(), '.config', 'renaiss', 'pending');
mkdirSync(folder, { mode: 0o700, recursive: true });
const active = new Set();

export function operation(network, builder, kind, owner, item, quantity) {
  if (
    !/^0x[0-9a-f]{40}$/i.test(owner) ||
    !/^(?:[\da-f-]{36}|0x[\da-f]{64})$/i.test(item) ||
    !['pull', 'buyback'].includes(kind) ||
    (quantity !== undefined &&
      (kind !== 'pull' || !Number.isSafeInteger(quantity) || quantity < 1))
  )
    throw new Error('Invalid operation');
  const scope = [network, builder, kind, owner, item];
  if (quantity !== undefined) scope.push(String(quantity));
  const digest = createHash('sha256')
    .update(scope.join('/').toLowerCase())
    .digest('hex');
  const file = join(folder, digest);
  function read() {
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  function save(data) {
    const tmp = `${file}.${randomUUID()}`;
    writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    renameSync(tmp, file);
  }
  return {
    read,
    async submit(payload, forward) {
      if (active.has(file))
        return { status: 409, data: { error: 'Request in progress' } };
      active.add(file);
      try {
        const previous = read();
        if (previous?.requestId)
          return { status: 200, data: { requestId: previous.requestId } };
        if (previous && kind === 'buyback')
          return {
            status: 409,
            data: {
              error:
                'Buyback outcome unknown. Check wallet activity before retrying.',
            },
          };
        if (!previous && !payload)
          return { status: 200, data: { requestId: null } };
        // Persist before submission. A pull with the same signed nonce is idempotent upstream.
        const body = previous?.payload ?? payload;
        if (!previous)
          save(kind === 'pull' ? { payload: body } : { submitted: true });
        const response = await forward(body);
        if (response.ok) {
          const data = await response.json();
          if (typeof data.requestId !== 'string')
            throw new Error('Missing request ID');
          save({ requestId: data.requestId });
          return {
            status: response.status,
            data: { requestId: data.requestId },
          };
        }
        if (response.status >= 400 && response.status < 500 && !previous)
          rmSync(file, { force: true });
        return { status: response.status, data: await response.json() };
      } finally {
        active.delete(file);
      }
    },
    finish(id) {
      if (!id || active.has(file)) return false;
      const previous = read();
      if (!previous) return true;
      if (previous.requestId !== id) return false;
      rmSync(file, { force: true });
      return true;
    },
  };
}
