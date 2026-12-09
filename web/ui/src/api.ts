import { createHttpClient, HttpError } from './utils/http-client';

/** Client for the local server's JSON API (web/server.py) */
const http = createHttpClient({ baseUrl: '/api' });

export interface BucketObject {
    key: string;
    size: number;
    /** ISO 8601 timestamp */
    modified: string;
}

export interface ObjectList {
    bucket: string;
    objects: BucketObject[];
    /** Plan size in bytes, or null when ARVAN_QUOTA_GB is unset */
    quota: number | null;
}

export interface Traffic {
    /** Outbound bytes (downloads from the bucket) */
    download: number;
    /** Inbound bytes (uploads to the bucket) */
    upload: number;
    size: number | null;
    /** ISO 8601 time Arvan last refreshed the numbers (every ~5 minutes) */
    modified: string | null;
}

export interface Usage {
    /** null when ARVAN_API_KEY is not set */
    traffic: Traffic | null;
    /** Plan traffic in bytes, or null when ARVAN_TRAFFIC_QUOTA_GB is unset */
    trafficQuota: number | null;
    configured: boolean;
}

export interface UploadOptions {
    overwrite: boolean;
    onProgress: (fraction: number) => void;
}

interface TransferState {
    sent: number;
    total: number;
    done: boolean;
    error: string | null;
}

/** Object keys may contain '/', which must stay a path separator */
const encodeKey = (key: string): string => key.split('/').map(encodeURIComponent).join('/');

const objectPath = (key: string) => `/objects/${encodeKey(key)}`;

export const listObjects = () => http.get<ObjectList>('/objects');

export const deleteObject = (key: string) => http.delete<void>(objectPath(key));

export const getUsage = (refresh = false) => http.get<Usage>('/usage', { query: { refresh } });

const POLL_MS = 500;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const newTransferId = (): string =>
    globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Server-side progress of an upload or download, or null if the server does not know it (yet) */
const transferState = (id: string) =>
    http.get<TransferState>(`/transfers/${encodeURIComponent(id)}`).catch(() => null);

// Progress comes from the server, not from the browser's upload progress: the browser
// only measures the hop to the local server, which finishes in a second or two
// while the server is still sending the file on to Arvan.
export async function uploadObject(key: string, file: File, { overwrite, onProgress }: UploadOptions): Promise<void> {
    const id = newTransferId();
    let done = false;

    const poll = async () => {
        while (!done) {
            await sleep(POLL_MS);
            const state = await transferState(id);
            // Hold below 100% until the server confirms the object is stored
            if (!done && state && state.total > 0) onProgress(Math.min(state.sent / state.total, 0.99));
        }
    };

    void poll();
    try {
        await http.put(objectPath(key), {
            body: file,
            query: { overwrite },
            headers: { 'X-Transfer-Id': id },
        });
        onProgress(1);
    } finally {
        done = true;
    }
}

/** How long to wait for the browser to start a download before giving up on progress */
const DOWNLOAD_START_TIMEOUT_MS = 30_000;
/** Stop showing progress if no bytes move for this long (e.g. a lost connection) */
const DOWNLOAD_STALL_TIMEOUT_MS = 120_000;

/**
 * Starts a native browser download (saved by the browser, never held in page memory)
 * and resolves when the server has sent the whole file. onProgress gets null while
 * the size is unknown, then a fraction.
 */
export async function downloadObject(key: string, onProgress: (fraction: number | null) => void): Promise<void> {
    const id = newTransferId();
    const link = document.createElement('a');
    link.href = http.url(`/download/${encodeKey(key)}`, { id });
    link.download = '';
    document.body.append(link);
    link.click();
    link.remove();

    const started = Date.now();
    let lastSent = -1;
    let lastChange = started;
    onProgress(null);
    for (;;) {
        await sleep(POLL_MS);
        const state = await transferState(id);
        if (!state) {
            // The browser may not have sent the request yet
            if (Date.now() - started > DOWNLOAD_START_TIMEOUT_MS) return;
            continue;
        }
        if (state.error && state.error !== 'cancelled') throw new HttpError(state.error, 0);
        if (state.done) return;
        if (state.sent !== lastSent) {
            lastSent = state.sent;
            lastChange = Date.now();
        } else if (Date.now() - lastChange > DOWNLOAD_STALL_TIMEOUT_MS) {
            return;
        }
        onProgress(state.total > 0 ? state.sent / state.total : null);
    }
}
