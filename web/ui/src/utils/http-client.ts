/**
 * Small reusable HTTP client built on XMLHttpRequest.
 *
 * XHR rather than fetch because it is the one browser API that gives upload
 * progress events, and it streams File/Blob bodies without reading them first.
 * Responses are parsed as JSON when the server says so, otherwise returned as text;
 * empty responses (e.g. 204) resolve to undefined.
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type QueryValue = string | number | boolean | null | undefined;
export type Query = Record<string, QueryValue>;

export interface RequestOptions {
    method?: HttpMethod;
    /** Appended as a query string; null/undefined/false values are left out */
    query?: Query;
    headers?: Record<string, string>;
    /** Raw body, sent as is (File, Blob, FormData, string…) */
    body?: XMLHttpRequestBodyInit | null;
    /** Serialized as JSON with a matching Content-Type; ignored when body is set */
    json?: unknown;
    /** Fraction 0–1 of the request body sent by the browser */
    onUploadProgress?: (fraction: number) => void;
    signal?: AbortSignal;
    /** Milliseconds; 0 (default) means no timeout */
    timeout?: number;
}

export class HttpError extends Error {
    constructor(
        message: string,
        /** HTTP status, or 0 for network errors, timeouts and aborts */
        readonly status: number,
        /** Parsed response body, when there was one */
        readonly body?: unknown,
    ) {
        super(message);
        this.name = 'HttpError';
    }
}

/** Builds `path?query`, skipping null/undefined/false values */
export function withQuery(path: string, query?: Query): string {
    if (!query) return path;
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) {
        if (value === null || value === undefined || value === false) continue;
        params.append(name, value === true ? '1' : String(value));
    }
    const qs = params.toString();
    if (!qs) return path;
    const separator = path.includes('?') ? '&' : '?';
    return `${path}${separator}${qs}`;
}

function parseBody(xhr: XMLHttpRequest): unknown {
    const text = xhr.responseText;
    if (!text) return undefined;
    if ((xhr.getResponseHeader('Content-Type') ?? '').includes('json')) {
        try {
            return JSON.parse(text);
        } catch {
            return text;
        }
    }
    return text;
}

/** Error message from a `{ "error": "..." }` body, or the status line */
function errorMessage(xhr: XMLHttpRequest, body: unknown): string {
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
        return body.error;
    }
    return `${xhr.status} ${xhr.statusText}`.trim();
}

export interface HttpClient {
    request<T = unknown>(path: string, options?: RequestOptions): Promise<T>;
    get<T = unknown>(path: string, options?: Omit<RequestOptions, 'method' | 'body' | 'json'>): Promise<T>;
    post<T = unknown>(path: string, options?: Omit<RequestOptions, 'method'>): Promise<T>;
    put<T = unknown>(path: string, options?: Omit<RequestOptions, 'method'>): Promise<T>;
    delete<T = unknown>(path: string, options?: Omit<RequestOptions, 'method' | 'body' | 'json'>): Promise<T>;
    /** Absolute-to-the-app URL for a path, e.g. for links the browser opens itself */
    url(path: string, query?: Query): string;
}

export function createHttpClient({ baseUrl = '' }: { baseUrl?: string } = {}): HttpClient {
    const url = (path: string, query?: Query) => withQuery(`${baseUrl}${path}`, query);

    function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
        const { method = 'GET', query, headers = {}, json, onUploadProgress, signal, timeout = 0 } = options;
        let { body = null } = options;

        return new Promise<T>((resolve, reject) => {
            if (signal?.aborted) {
                reject(new HttpError('Request aborted', 0));
                return;
            }

            const xhr = new XMLHttpRequest();
            xhr.open(method, url(path, query));
            xhr.timeout = timeout;

            if (body === null && json !== undefined) {
                body = JSON.stringify(json);
                xhr.setRequestHeader('Content-Type', 'application/json');
            }
            for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);

            if (onUploadProgress) {
                xhr.upload.onprogress = (e) => {
                    if (e.lengthComputable) onUploadProgress(e.loaded / e.total);
                };
            }

            const onAbort = () => xhr.abort();
            signal?.addEventListener('abort', onAbort, { once: true });
            const cleanup = () => signal?.removeEventListener('abort', onAbort);

            xhr.onload = () => {
                cleanup();
                const parsed = parseBody(xhr);
                if (xhr.status >= 200 && xhr.status < 300) resolve(parsed as T);
                else reject(new HttpError(errorMessage(xhr, parsed), xhr.status, parsed));
            };
            xhr.onerror = () => {
                cleanup();
                reject(new HttpError('Network error', 0));
            };
            xhr.ontimeout = () => {
                cleanup();
                reject(new HttpError('Request timed out', 0));
            };
            xhr.onabort = () => {
                cleanup();
                reject(new HttpError('Request aborted', 0));
            };

            xhr.send(body);
        });
    }

    return {
        request,
        get: <T>(path: string, options?: RequestOptions) => request<T>(path, { ...options, method: 'GET' }),
        post: <T>(path: string, options?: RequestOptions) => request<T>(path, { ...options, method: 'POST' }),
        put: <T>(path: string, options?: RequestOptions) => request<T>(path, { ...options, method: 'PUT' }),
        delete: <T>(path: string, options?: RequestOptions) => request<T>(path, { ...options, method: 'DELETE' }),
        url,
    };
}
