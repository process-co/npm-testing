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

## Switch a test between mock and live requests

Use `testApi` for tests that can run in either mode. Pass `api.fetch` to your code. The default is an in-memory mock. Missing replies fail the test and never trigger a network request.

```ts
import { testApi } from '@process.co/testing';
import assert from 'node:assert/strict';
import test from 'node:test';

test('reads a profile', async t => {
  const api = testApi(t, 'https://api.example');
  if (api.mode === 'mock') api.reply('GET', '/me', { id: 'host' });
  const response = await api.fetch('/me');
  assert.equal(response.status, 200);
});
```

Replace the example origin and path with a provider's sandbox endpoint. Run `npm test` for mocks. To send real requests from a trusted local machine, set the exact origin for one command.

```sh
PROCESS_TEST_LIVE_ORIGIN=https://api.example npm test
```

- All tests using `testApi` with that origin can go live in that run. Other origins stay mocked. Check `api.mode` when you need to assert which mode ran.
- Use HTTPS. HTTP is accepted only for loopback. Live requests reject redirects and other origins. GET and HEAD are enabled by default. For a test that intentionally writes to a sandbox, pass `{ liveMethods: ['POST'] }` as the third argument. Real writes can persist.
- Supply credentials only in the live branch from local secrets. The helper supplies none. Keep tokens out of fixtures, logs and source control.
- With Axios 1.x from 1.12.0, use `axios.create(api.axiosConfig(axios))` to route the client through the same Fetch transport. Keep the supplied adapter and environment intact.
- A matching live request configuration is rejected in CI, Process source build jobs and npm offline mode. These checks help prevent accidental use. The helper controls only the client you inject. It does not isolate the machine or intercept other network clients.

`mockFetch` and `mockHttp` always use fixtures, even when the variable is set.

## Fixtures

- `reply(method, path, json?, { status?, headers? })` queues a JSON response. Include the exact encoded query string. Repeated matches consume replies in order. Omit the body for a 204.
- `calls` records the method, path, headers and UTF-8 body of each request. Use small test payloads. The helpers buffer the body in memory.
- `assertDone()` checks for unused replies and unexpected requests. Teardown checks this automatically and removes the socket. Unexpected Fetch requests reject. Unexpected HTTP requests return 500 and fail the teardown.
