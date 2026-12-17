import Debug from 'debug';
import type { Request, Response } from 'express';

const debug = Debug('WebJamSocketServer:songProxy');
const UPSTREAM_TIMEOUT_MS = 10_000;

// Mirrors PUBLIC_SONG_FIELDS in web-jam-back's src/model/song/public-song.ts. Checked again here
// so a private field the company server ever returned would still stop at this one.
const PUBLIC_SONG_FIELDS = new Set([
  '_id', 'title', 'artist', 'composer', 'category', 'album', 'year', 'url', 'image', 'orderBy',
]);

const publicSong = (song: Record<string, unknown>) => Object.fromEntries(
  Object.entries(song).filter(([field]) => PUBLIC_SONG_FIELDS.has(field)),
);

// Nothing from the visitor's request is passed on: no cookies, authorization or query string.
const getSongs = async (_req: Request, res: Response): Promise<void> => {
  try {
    const upstream = await fetch(`${process.env.BackendUrl}/song`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!upstream.ok) throw new Error(`${upstream.status} ${upstream.statusText}`);
    const songs = (await upstream.json()) as Record<string, unknown>[];
    res.status(200).json(songs.map(publicSong));
  } catch (e) {
    debug((e as Error).message);
    res.status(502).json({ message: 'Unable to read songs' });
  }
};

const refuseWrite = (_req: Request, res: Response): void => {
  res.set('Allow', 'GET, HEAD').status(405).json({ message: 'Method not allowed' });
};

export default { getSongs, refuseWrite };
