import Debug from 'debug';
import type { Request, Response } from 'express';

const debug = Debug('WebJamSocketServer:songProxy');
const UPSTREAM_TIMEOUT_MS = 10_000;

// Mirrors PUBLIC_SONG_FIELDS in web-jam-back's src/model/song/public-song.ts, with the types and
// required fields of its song schema. Checked again here so a private field, or private data nested
// inside a public one, would still stop at this server if the company server ever returned it.
const PUBLIC_SONG_FIELDS = {
  _id: 'string',
  title: 'string',
  artist: 'string',
  composer: 'string',
  category: 'string',
  album: 'string',
  year: 'number',
  url: 'string',
  image: 'string',
  orderBy: 'number',
};
const REQUIRED_FIELDS = ['title', 'artist', 'category'];

const publicSong = (song: unknown) => {
  // An optional field saved as null has no value, so it is left out like a missing one.
  const values = new Map(Object.entries(song as object).filter(([, value]) => value !== null));
  for (const field of REQUIRED_FIELDS) {
    if (!values.get(field)) throw new Error(`song without ${field}`);
  }
  const fields = Object.entries(PUBLIC_SONG_FIELDS).filter(([field]) => values.has(field));
  return Object.fromEntries(fields.map(([field, type]) => {
    const value: unknown = values.get(field);
    if (typeof value !== type) throw new Error(`song ${field} is not a ${type}`);
    return [field, value];
  }));
};

// Nothing from the visitor's request is passed on: no cookies, authorization or query string.
const getSongs = async (_req: Request, res: Response): Promise<void> => {
  try {
    const upstream = await fetch(`${process.env.BackendUrl}/song`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!upstream.ok) throw new Error(`${upstream.status} ${upstream.statusText}`);
    const songs: unknown = await upstream.json();
    if (!Array.isArray(songs)) throw new Error('song list is not a list');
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
