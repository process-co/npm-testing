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
export {};
