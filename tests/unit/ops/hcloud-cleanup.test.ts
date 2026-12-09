import { describe, expect, it } from 'vitest';
import { deleteResources, destroyExitCode, FIREWALL_WAITS_MS } from '@/deploy/release/lib/hcloud.mjs';

// Release builder cleanup: Hetzner detaches a firewall some time after its server is deleted (422 resource_in_use).
// That must not fail a build whose images are already loaded; a builder SERVER that is not gone still must. No network.

const labels = { 'managed-by': 'polutek-release', role: 'builder', run: 'abc-1' };
const resource = (id: number) => ({ id, name: 'polutek-rb-abc-1', labels, public_net: { ipv4: { ip: '192.0.2.10' } } });
const resources = { servers: [resource(1)], firewalls: [resource(2)], keys: [resource(3)] };

function harness({ firewallFailures = 0, serverFails = false, keyFails = false } = {}) {
  const calls: string[] = [];
  const logs: string[] = [];
  const pauses: number[] = [];
  let left = firewallFailures;
  const call = async (method: string, path: string): Promise<any> => {
    calls.push(`${method} ${path}`);
    if (path.startsWith('/servers/') && serverFails) throw new Error('server delete failed');
    if (path.startsWith('/ssh_keys/') && keyFails) throw new Error('key delete failed');
    if (path.startsWith('/firewalls/') && left > 0) { left -= 1; throw new Error('HTTP 422 resource_in_use'); }
    return path.startsWith('/servers/') ? { action: { id: 9 } } : {};
  };
  const deps = { call: call as never, wait: (async () => ({})) as never, pause: (async (ms: number) => { pauses.push(ms); }) as never };
  const run = () => deleteResources(resources, '198.51.100.1', (m: string) => logs.push(m), deps);
  return { run, calls, logs, pauses };
}

describe('release builder cleanup', () => {
  it('waits and retries the firewall until Hetzner has detached it', async () => {
    const h = harness({ firewallFailures: 3 });
    const deleted = await h.run();
    expect(deleted).toEqual({ servers: [1], firewalls: [2], ssh_keys: [3] });
    expect(h.pauses).toEqual(FIREWALL_WAITS_MS.slice(0, 3));
    expect(h.calls.filter((c) => c === 'DELETE /firewalls/2')).toHaveLength(4);
  });

  it('only warns when the firewall stays in use, and still deletes the ssh key', async () => {
    const h = harness({ firewallFailures: 1000 });
    const deleted = await h.run();
    expect(deleted).toEqual({ servers: [1], firewalls: [], ssh_keys: [3] });
    expect(h.pauses).toHaveLength(FIREWALL_WAITS_MS.length);
    expect(h.logs.join('\n')).toContain('WARN: firewall 2');
  });

  it('waits at least three minutes in total for the detach', () => {
    expect(FIREWALL_WAITS_MS.reduce((a: number, b: number) => a + b, 0)).toBeGreaterThanOrEqual(180_000);
  });

  it('fails when the server cannot be deleted', async () => {
    await expect(harness({ serverFails: true }).run()).rejects.toThrow('server delete failed');
  });

  it('only warns for an ssh key', async () => {
    const h = harness({ keyFails: true });
    await expect(h.run()).resolves.toMatchObject({ servers: [1], ssh_keys: [] });
    expect(h.logs.join('\n')).toContain('WARN: ssh key 3');
  });

  it('destroy exits non-zero exactly when a builder server is still listed', () => {
    expect(destroyExitCode({ servers: [{}], firewalls: [], ssh_keys: [] })).toBe(3);
    expect(destroyExitCode({ servers: [], firewalls: [{}], ssh_keys: [{}] })).toBe(0);
  });
});
