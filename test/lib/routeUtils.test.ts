import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import type { Response } from 'express';
import routeUtils from '#src/lib/routeUtils.js';

const HTML = '<!doctype html><title>artist site</title>';
const PUBLIC_SONG = {
  _id: '1', title: 'Truth', artist: 'Josh & Maria', composer: 'Josh', category: 'original',
  album: 'Live', year: 2026, url: 'https://example.com/truth.mp3', image: 'truth.png', orderBy: 3,
};

const listen = async (handler: http.RequestListener) => {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
};

const close = (server: http.Server) => new Promise<void>((resolve) => {
  server.close(() => resolve());
  server.closeAllConnections();
});

describe('routeUtils', () => {
  let site: { server: http.Server; url: string },
    company: { server: http.Server; url: string },
    companyRequests: http.IncomingMessage[],
    companyReply: http.RequestListener;

  const companySends = (body: unknown, status = 200) => {
    companyReply = (_req, res) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
  };

  beforeEach(async () => {
    companyRequests = [];
    companySends([PUBLIC_SONG]);
    company = await listen((req, res) => { companyRequests.push(req); companyReply(req, res); });
    vi.stubEnv('BackendUrl', company.url);

    const app = express();
    // The built front end is not in this repo, so stand in for the file the fallback sends.
    app.response.sendFile = function sendFile(this: Response) { this.type('html').send(HTML); };
    routeUtils.setRoot(app);
    site = await listen(app);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await close(site.server);
    await close(company.server);
  });

  it.each(['/', '/music/songs', '/song/1'])('serves the site page at %s', async (path) => {
    const res = await fetch(`${site.url}${path}`);
    expect(await res.text()).toBe(HTML);
    expect(companyRequests).toHaveLength(0);
  });

  describe('GET /song', () => {
    it('answers with the company song list instead of the site page', async () => {
      const res = await fetch(`${site.url}/song`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(await res.json()).toEqual([PUBLIC_SONG]);
    });

    it('drops every field outside the public list', async () => {
      companySends([{
        ...PUBLIC_SONG, recordings: [{ _id: 'r1' }], splits: [{ writer: 'Josh', share: 50 }], notes: 'private', __v: 0,
      }]);
      expect(await (await fetch(`${site.url}/song`)).json()).toEqual([PUBLIC_SONG]);
    });

    it('forwards no credentials and no query string', async () => {
      await fetch(`${site.url}/song?title=Truth&token=secret`, {
        headers: { Authorization: 'Bearer secret', Cookie: 'session=secret', 'X-Api-Key': 'secret' },
      });
      expect(companyRequests).toHaveLength(1);
      const [{ method, url, rawHeaders }] = companyRequests;
      expect({ method, url }).toEqual({ method: 'GET', url: '/song' });
      expect(rawHeaders.join('\n')).not.toMatch(/secret|authorization|cookie|x-api-key/i);
    });

    it('shows an edit on the next request', async () => {
      await fetch(`${site.url}/song`);
      companySends([{ ...PUBLIC_SONG, title: 'Truth (edited)' }]);
      const [song] = await (await fetch(`${site.url}/song`)).json() as { title: string }[];
      expect(song.title).toBe('Truth (edited)');
    });

    it('accepts a song with only its required fields, and leaves out optional ones saved as null', async () => {
      const { title, artist, category } = PUBLIC_SONG;
      companySends([
        { title, artist, category },
        { ...PUBLIC_SONG, composer: null, album: null, year: null, url: null, image: null, orderBy: null },
        { ...PUBLIC_SONG, composer: '', image: '', orderBy: 0 },
      ]);
      const res = await fetch(`${site.url}/song`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([
        { title, artist, category },
        { _id: PUBLIC_SONG._id, title, artist, category },
        { ...PUBLIC_SONG, composer: '', image: '', orderBy: 0 },
      ]);
    });

    it('passes an empty list through as an empty list', async () => {
      companySends([]);
      const res = await fetch(`${site.url}/song`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual([]);
    });
  });

  it('answers HEAD /song like GET', async () => {
    const res = await fetch(`${site.url}/song`, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('refuses %s /song without calling the company server', async (method) => {
    const res = await fetch(`${site.url}/song`, { method, headers: { Authorization: 'Bearer secret' } });
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET, HEAD');
    expect(companyRequests).toHaveLength(0);
  });

  describe('when the company list cannot be read', () => {
    const expectFailure = async () => {
      const res = await fetch(`${site.url}/song`);
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ message: 'Unable to read songs' });
    };

    it('reports a company server error without its details', async () => {
      companySends({ message: 'private detail' }, 500);
      await expectFailure();
    });

    it('reports a reply that is not JSON', async () => {
      companyReply = (_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(HTML); };
      await expectFailure();
    });

    it('reports a reply that is not a list', async () => {
      companySends({ songs: [PUBLIC_SONG] });
      await expectFailure();
    });

    it.each([
      ['an error message in place of a song', { message: 'unavailable' }],
      ['writer shares nested in composer', { ...PUBLIC_SONG, composer: { writers: [{ share: 25 }] } }],
      ['a list in place of a number', { ...PUBLIC_SONG, orderBy: [{ share: 25 }] }],
      ['a year sent as text', { ...PUBLIC_SONG, year: '2026' }],
      ['a title that is not text', { ...PUBLIC_SONG, title: 7 }],
      ['no title', { ...PUBLIC_SONG, title: undefined }],
      ['an empty artist', { ...PUBLIC_SONG, artist: '' }],
      ['a null category', { ...PUBLIC_SONG, category: null }],
      ['null in place of a song', null],
      ['text in place of a song', 'Truth'],
      ['a list in place of a song', [PUBLIC_SONG]],
    ])('reports a list holding %s, even beside a good song', async (_case, entry) => {
      companySends([PUBLIC_SONG, entry]);
      await expectFailure();
    });

    it.each(Object.keys(PUBLIC_SONG))('reports a list holding private data nested inside %s', async (field) => {
      companySends([{ ...PUBLIC_SONG, [field]: { share: 25 } }]);
      await expectFailure();
    });

    it('reports a company server that is down', async () => {
      await close(company.server);
      await expectFailure();
    });

    it('reports a missing BackendUrl', async () => {
      vi.stubEnv('BackendUrl', undefined);
      await expectFailure();
    });

    it('gives up on a company server that never answers', async () => {
      const realTimeout = AbortSignal.timeout.bind(AbortSignal);
      const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(50));
      companyReply = () => { /* never answers */ };
      await expectFailure();
      expect(timeout).toHaveBeenCalledWith(10_000);
    });
  });
});
