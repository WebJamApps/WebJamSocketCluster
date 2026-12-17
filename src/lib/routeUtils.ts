import path from 'node:path';
import type { Request, Response } from 'express';
import type { Express } from 'express-serve-static-core';
import songProxy from './songProxy.js';

const setRoot = (app: Express) => {
  app.get('/', (_req:Request, res:Response) => {
    res.sendFile(path.normalize(path.join(import.meta.dirname, '../../../JaMmusic/dist/index.html')));
  });
  app.route('/song').get(songProxy.getSongs).all(songProxy.refuseWrite);
  app.get('/*splat', (req:Request, res:Response) => {
    res.sendFile(path.normalize(path.join(import.meta.dirname, '../../../JaMmusic/dist/index.html')));
  });
};

export default { setRoot };
