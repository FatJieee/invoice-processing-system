import type { Server } from 'node:http';
import type { Express } from 'express';

/** There is no login yet, so the server must not be reachable from other machines. */
export function listen(app: Express, port: number): Promise<Server> {
  return new Promise((resolve, reject) => {
    // Express passes a failure such as a busy port to this same callback.
    const server = app.listen(port, '127.0.0.1', (error?: Error) => (error ? reject(error) : resolve(server)));
  });
}
