import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
function fixture() {
    const calls = [];
    const pending = [];
    const unexpected = [];
    function reply(method, path, body, options = {}) {
        if (!path.startsWith('/') || path.startsWith('//') || path.includes('#')) {
            throw new TypeError('Expected a path such as /users/me?page=1');
        }
        const status = options.status ?? 200;
        const headers = new Headers(options.headers);
        const json = JSON.stringify(body);
        if (json !== undefined && !headers.has('content-type'))
            headers.set('content-type', 'application/json');
        // Validate status, headers and body combinations before starting a request.
        new Response(json, { status, headers });
        pending.push({ method: method.toUpperCase(), path, status, headers, body: json });
    }
    function match(call, validOrigin = true) {
        calls.push(call);
        const index = pending.findIndex(item => item.method === call.method && item.path === call.path);
        if (validOrigin && index >= 0)
            return pending.splice(index, 1)[0];
        // Keep query values, headers and bodies out of test failure messages.
        const message = 'Unexpected ' + call.method + ' ' + call.path.split('?')[0]
            + (validOrigin ? '' : ' (wrong origin)');
        unexpected.push(message);
        throw new Error(message);
    }
    function assertDone() {
        const missing = pending.map(item => 'Unused reply for ' + item.method + ' ' + item.path.split('?')[0]);
        if (unexpected.length || missing.length)
            throw new Error([...unexpected, ...missing].join('\n'));
    }
    return { api: { calls, reply, assertDone }, match };
}
/** Inject this fetch into the client under test. No globals are modified. */
export function mockFetch(t, origin = 'http://localhost') {
    const base = new URL(origin);
    const { api, match } = fixture();
    t.after(api.assertDone);
    const fetch = async (input, init) => {
        const request = new Request(typeof input === 'string' ? new URL(input, base) : input, init);
        request.signal.throwIfAborted();
        const url = new URL(request.url);
        const result = match({
            method: request.method,
            path: url.pathname + url.search,
            headers: Object.fromEntries(request.headers),
            body: await request.text(),
        }, url.origin === base.origin);
        return new Response(request.method === 'HEAD' ? null : result.body, {
            status: result.status, headers: result.headers,
        });
    };
    return { ...api, fetch };
}
/** Serve real Node HTTP requests on an isolated Unix socket, without a TCP listener. */
export async function mockHttp(t) {
    const { api, match } = fixture();
    const directory = await mkdtemp(join(tmpdir(), 'pct-'));
    const socketPath = join(directory, 'api.sock');
    const server = createServer(async (request, response) => {
        try {
            const chunks = [];
            for await (const chunk of request)
                chunks.push(chunk);
            const result = match({
                method: request.method ?? 'GET',
                path: request.url ?? '/',
                headers: request.headers,
                body: Buffer.concat(chunks).toString('utf8'),
            });
            response.writeHead(result.status, Object.fromEntries(result.headers));
            response.end(result.body);
        }
        catch {
            response.writeHead(500);
            response.end('Unexpected mock request');
        }
    });
    async function cleanup() {
        try {
            if (server.listening) {
                const closed = once(server, 'close');
                server.close();
                server.closeAllConnections();
                await closed;
            }
        }
        finally {
            await rm(directory, { recursive: true, force: true });
        }
    }
    try {
        server.listen(socketPath);
        await once(server, 'listening');
    }
    catch (error) {
        await cleanup();
        throw error;
    }
    t.after(async () => {
        await cleanup();
        api.assertDone();
    });
    return {
        ...api, socketPath,
        axios: { baseURL: 'http://localhost', socketPath, allowedSocketPaths: [socketPath], proxy: false, maxRedirects: 0 },
    };
}
function providerOrigin(value) {
    let url;
    try {
        url = new URL(value);
    }
    catch {
        throw new TypeError('Expected an HTTP(S) origin without a path or credentials');
    }
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
        || url.hostname.includes('*') || url.username || url.password || url.pathname !== '/' || url.search || url.hash
        || !/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value)) {
        throw new TypeError('Use an HTTPS origin without a path or credentials. HTTP is allowed on loopback.');
    }
    return url.origin;
}
/**
 * Select live transport only when the local caller opts into this exact origin.
 * Unrelated providers stay mocked. The mock-only helpers never consult the environment.
 */
export function testApi(t, origin, options = {}) {
    const baseURL = providerOrigin(origin);
    const optedIn = process.env.PROCESS_TEST_LIVE_ORIGIN?.trim();
    const transport = (fetch) => ({
        fetch,
        axiosConfig(axios) {
            // Earlier adapters can ignore env.fetch and send a real request even in mock mode.
            const version = /^1\.(\d+)\.\d+$/.exec(axios.VERSION);
            if (!version || Number(version[1]) < 12) {
                throw new Error('testApi requires Axios 1.x with custom Fetch support (1.12.0 or later)');
            }
            return { baseURL, adapter: 'fetch', env: { fetch } };
        },
    });
    if (!optedIn || providerOrigin(optedIn) !== baseURL) {
        const api = mockFetch(t, baseURL);
        return { ...api, ...transport(api.fetch), mode: 'mock' };
    }
    if (process.env.CI || process.env.PROCESS_SOURCE_BUILD_JOB_UID
        || [process.env.npm_config_offline, process.env.NPM_CONFIG_OFFLINE].some(value => value === 'true' || value === '1')) {
        throw new Error('Live requests are disabled in CI and offline builds. Unset PROCESS_TEST_LIVE_ORIGIN.');
    }
    const allowed = new Set(['GET', 'HEAD', ...(options.liveMethods ?? [])]);
    const send = globalThis.fetch;
    let active = true;
    t.after(() => { active = false; });
    const fetch = async (input, init) => {
        if (!active)
            throw new Error('This live test has finished');
        const request = new Request(typeof input === 'string' ? new URL(input, baseURL) : input, init);
        if (new URL(request.url).origin !== baseURL)
            throw new Error('Live request outside the selected origin');
        if (!allowed.has(request.method))
            throw new Error('Live method requires explicit opt-in via liveMethods');
        // Do not forward a request to another destination via a provider redirect.
        return send(request, { redirect: 'error' });
    };
    return { mode: 'live', ...transport(fetch) };
}
