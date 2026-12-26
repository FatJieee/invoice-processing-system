import type { Server } from 'node:http';
import type { Express } from 'express';

/** Only for local use until deployment, so the server is not reachable from other machines. */
export function listen(app: Express, port: number): Promise<Server> {
  return new Promise((resolve, reject) => {
    // Express passes a failure such as a busy port to this same callback.
    const server = app.listen(port, '127.0.0.1', (error?: Error) => (error ? reject(error) : resolve(server)));
  });
}
