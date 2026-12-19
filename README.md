# @process.co/testing

Test a Process element offline with Node 22.15 or later and `node:test`. Use synthetic credentials and data. Each fixture belongs to one test and automatically checks that every expected request occurred exactly once.

## Install

```sh
npm install --save-dev --save-exact @process.co/testing
```

Include the updated package manifest and lockfile with your project. Compile TypeScript tests to a separate directory before running `node --test` on the emitted files.

## Fetch

Pass `api.fetch` to the client you want to exercise. It handles relative paths and absolute URLs on the configured origin in memory. The default origin is `http://localhost`.

```ts
import { mockFetch } from '@process.co/testing';
import assert from 'node:assert/strict';
import test from 'node:test';

test('reads a user', async t => {
  const api = mockFetch(t, 'https://api.example');
  api.reply('GET', '/users/me', { id: 'host' });
  const res = await api.fetch('/users/me');
  assert.deepEqual(await res.json(), { id: 'host' });
  assert.equal(api.calls[0]?.path, '/users/me');
});
```

For code that uses global fetch, call `t.mock.method(globalThis, 'fetch', api.fetch)` before exercising it. Node restores the method after the test. Avoid global patches in concurrent tests.

## Node HTTP and Axios

On Linux and macOS, `mockHttp` runs an HTTP server on a private Unix socket. Pass `socketPath: api.socketPath` to Node's `http.request` or use the Axios settings below. Install Axios separately if your client uses it.

```ts
import { mockHttp } from '@process.co/testing';
import axios from 'axios';
import assert from 'node:assert/strict';
import test from 'node:test';

test('creates a meeting', async t => {
  const api = await mockHttp(t);
  api.reply('POST', '/meetings?page=1', { id: 42 }, { status: 201 });
  const client = axios.create(api.axios);
  const res = await client.post('/meetings?page=1', { topic: 'Demo' });
  assert.equal(res.status, 201);
  assert.equal(api.calls[0]?.body, '{"topic":"Demo"}');
});
```

The Axios settings use HTTP on localhost, disable proxies and redirects, and target only this socket. Inject that client into the code under test. Other clients continue to use their normal transports.

## Fixtures

- `reply(method, path, json?, { status?, headers? })` queues a JSON response. Include the exact encoded query string. Repeated matches consume replies in order. Omit the body for a 204.
- `calls` records the method, path, headers and UTF-8 body of each request. Use small test payloads. The helpers buffer the body in memory.
- `assertDone()` checks for unused replies and unexpected requests. Teardown checks this automatically and removes the socket. Unexpected Fetch requests reject. Unexpected HTTP requests return 500 and fail the teardown.
