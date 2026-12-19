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
