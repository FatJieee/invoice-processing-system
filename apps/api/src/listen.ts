import type { Server } from 'node:http';
import type { Express } from 'express';

/** By default the server is not reachable from other machines. */
export function listen(app: Express, port: number, host = '127.0.0.1'): Promise<Server> {
  return new Promise((resolve, reject) => {
    // Express passes a failure such as a busy port to this same callback.
    const server = app.listen(port, host, (error?: Error) => (error ? reject(error) : resolve(server)));
  });
}
