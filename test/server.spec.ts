import type { AddressInfo } from 'node:net';
import httpServer from '../src/app/httpServer.js';

const listen = httpServer.listen.bind(httpServer);
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
httpServer.listen = vi.fn() as unknown as typeof httpServer.listen;
const server = await import('../src/index.js');

const delay = (ms: number) => new Promise((resolve) => { setTimeout(() => resolve(true), ms); });

describe('server', () => {
  it('is defines the server', async () => {
    expect(server).toBeDefined();
    await delay(2000);
  });
  it('answers GET /health-check with OK instead of the site page', async () => {
    await new Promise<void>((resolve) => { listen(0, '127.0.0.1', () => resolve()); });
    try {
      const { port } = httpServer.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/health-check`);
      expect(await res.text()).toBe('OK');
      expect(res.status).toBe(200);
    } finally {
      httpServer.close();
      httpServer.closeAllConnections();
    }
  });
});
