import { type IncomingHttpHeaders } from 'node:http';
interface Context {
    after(fn: () => void | Promise<void>): void;
}
export interface RecordedRequest {
    readonly method: string;
    /** Includes the query string, in request order. */
    readonly path: string;
    readonly headers: IncomingHttpHeaders;
    readonly body: string;
}
export interface ReplyOptions {
    status?: number;
    headers?: Record<string, string>;
}
export interface Fixture {
    readonly calls: readonly RecordedRequest[];
    /** Queue a one-use JSON response. Omit the body for an empty response. */
    reply(method: string, path: string, body?: unknown, options?: ReplyOptions): void;
    /** Also checked automatically after the test. */
    assertDone(): void;
}
export interface FetchFixture extends Fixture {
    readonly fetch: typeof globalThis.fetch;
}
/** Inject this fetch into the client under test. No globals are modified. */
export declare function mockFetch(t: Context, origin?: string): FetchFixture;
export interface HttpFixture extends Fixture {
    readonly socketPath: string;
    readonly axios: {
        baseURL: string;
        socketPath: string;
        allowedSocketPaths: string[];
        proxy: false;
        maxRedirects: 0;
    };
}
/** Serve real Node HTTP requests on an isolated Unix socket, without a TCP listener. */
export declare function mockHttp(t: Context): Promise<HttpFixture>;
interface TestTransport {
    readonly fetch: typeof globalThis.fetch;
    /** Pass the installed Axios module to check custom Fetch support before creating a client. */
    axiosConfig(axios: {
        readonly VERSION: string;
    }): {
        baseURL: string;
        adapter: 'fetch';
        env: {
            fetch: typeof globalThis.fetch;
        };
    };
}
export type TestApi = TestTransport & (({
    readonly mode: 'mock';
} & Fixture) | {
    readonly mode: 'live';
});
export interface TestApiOptions {
    /** Additional methods permitted for this live test. GET and HEAD are always permitted. */
    liveMethods?: readonly ('POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS')[];
}
/**
 * Select live transport only when the local caller opts into this exact origin.
 * Unrelated providers stay mocked. The mock-only helpers never consult the environment.
 */
export declare function testApi(t: Context, origin: string, options?: TestApiOptions): TestApi;
export {};
