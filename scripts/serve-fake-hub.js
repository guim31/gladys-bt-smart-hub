// -----------------------------------------------------------------------------
// Serve the fake BT Smart Hub (test/helpers/fakeHub.js) over real HTTP, to
// check the integration against it in its locked container:
//
//   node scripts/serve-fake-hub.js [model=2] [port=80]
//
// Kept out of test/: node --test runs every .js file under a test directory.
// -----------------------------------------------------------------------------

import http from 'node:http';
import { FakeHub } from '../test/helpers/fakeHub.js';

const model = Number(process.argv[2] ?? 2);
const port = Number(process.argv[3] ?? 80);
const hub = new FakeHub({ model });

http
  .createServer((request, response) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const answer = hub.handle(request.method, `http://${request.headers.host}${request.url}`, {
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      console.log(`${request.method} ${request.url} ${answer.status}`);
      response.writeHead(answer.status, { 'content-type': 'application/javascript' });
      response.end(answer.body);
    });
  })
  .listen(port, () => console.log(`Fake Smart Hub ${model} on port ${port}`));
