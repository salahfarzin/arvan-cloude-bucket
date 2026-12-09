import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import {
    deleteObject,
    downloadObject,
    getUsage,
    listObjects,
    uploadObject,
    type BucketObject,
    type Usage,
} from './api';
import { DownloadIcon, IconButton, RefreshIcon, TrashIcon, UploadIcon } from './icons';
import { formatDate, formatSize } from './utils/format';
import { HttpError } from './utils/http-client';
import TableSkeleton from './TableSkeleton';
import UsageMeter from './UsageMeter';

type SortField = keyof BucketObject;

interface Sort {
    field: SortField;
    desc: boolean;
}

/** A download or delete in progress for one object */
interface RowAction {
    kind: 'download' | 'delete';
    /** 0–1, or null while unknown (spinner) */
    progress: number | null;
}

interface Upload {
    id: string;
    key: string;
    progress: number;
    error: string;
}

/** Lower-cased words, treating spaces, '_', '-', '.' and '/' as the same separator */
const searchWords = (text: string): string[] =>
    text
        .toLowerCase()
        .split(/[\s_.\-/]+/)
        .filter(Boolean);

/** Every word must appear in the name, in any order: "linux server" finds "Server_Linux_AMD64" */
const matchesAll = (name: string, words: string[]): boolean => {
    const haystack = searchWords(name).join(' ');
    return words.every((w) => haystack.includes(w));
};

const API_DOWN =
    "Can't reach the API server (web/server.py). Start it with `make ui` (or `make ui-dev`), then try again.";

/**
 * The API server always answers errors in JSON. A 5xx without a body comes from the
 * Vite dev proxy when nothing listens on port 8787, and "Network error" means the
 * server stopped after the page loaded.
 */
const isApiDown = (e: unknown): boolean =>
    e instanceof HttpError &&
    ((e.status >= 500 && (e.body === undefined || typeof e.body === 'string')) ||
        (e.status === 0 && e.message === 'Network error'));

const errorMessage = (e: unknown): string => {
    if (isApiDown(e)) return API_DOWN;
    return e instanceof Error ? e.message : String(e);
};

export default function App() {
    const [bucket, setBucket] = useState('');
    const [objects, setObjects] = useState<BucketObject[]>([]);
    const [quota, setQuota] = useState<number | null>(null);
    const [usage, setUsage] = useState<Usage | null>(null);
    const [usageError, setUsageError] = useState('');
    const [loading, setLoading] = useState(true);
    // False until the first list request settles; drives the skeleton
    const [loaded, setLoaded] = useState(false);
    const [error, setError] = useState('');
    const [filter, setFilter] = useState('');
    const [sort, setSort] = useState<Sort>({ field: 'modified', desc: true });
    const [uploads, setUploads] = useState<Upload[]>([]);
    const [dragging, setDragging] = useState(false);
    const [rowActions, setRowActions] = useState<Record<string, RowAction>>({});

    const loadUsage = useCallback(async (force = false) => {
        try {
            setUsage(await getUsage(force));
            setUsageError('');
        } catch (e) {
            setUsageError(errorMessage(e));
        }
    }, []);

    const refresh = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const data = await listObjects();
            setBucket(data.bucket);
            setObjects(data.objects);
            setQuota(data.quota);
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setLoading(false);
            setLoaded(true);
        }
    }, []);

    useEffect(() => {
        refresh();
        loadUsage();
    }, [refresh, loadUsage]);

    const visible = useMemo(() => {
        const words = searchWords(filter);
        const rows = objects.filter((o) => matchesAll(o.key, words));
        const { field, desc } = sort;
        rows.sort((a, b) => Number(a[field] > b[field]) - Number(a[field] < b[field]));
        return desc ? rows.reverse() : rows;
    }, [objects, filter, sort]);

    const totalSize = visible.reduce((sum, o) => sum + o.size, 0);
    const usedSize = objects.reduce((sum, o) => sum + o.size, 0);

    const toggleSort = (field: SortField) =>
        setSort((s) => ({ field, desc: s.field === field ? !s.desc : field !== 'key' }));

    const sortMark = (field: SortField) => (sort.field === field ? (sort.desc ? ' ↓' : ' ↑') : '');

    const updateUpload = (id: string, patch: Partial<Upload>) =>
        setUploads((list) => list.map((u) => (u.id === id ? { ...u, ...patch } : u)));

    const upload = async (file: File) => {
        // Ask before sending: the server only answers 409 after the whole body arrived
        const overwrite = objects.some((o) => o.key === file.name);
        if (overwrite && !window.confirm(`'${file.name}' already exists. Overwrite it?`)) return;

        const id = `${file.name}-${Date.now()}-${Math.random()}`;
        setUploads((list) => [...list, { id, key: file.name, progress: 0, error: '' }]);
        const onProgress = (progress: number) => updateUpload(id, { progress });
        try {
            await uploadObject(file.name, file, { overwrite, onProgress });
            setUploads((list) => list.filter((u) => u.id !== id));
            refresh();
        } catch (e) {
            updateUpload(id, { error: errorMessage(e) });
        }
    };

    const uploadFiles = (files: FileList | null) => {
        if (files) Array.from(files).forEach(upload);
    };

    const setRowAction = (key: string, action: RowAction | null) =>
        setRowActions((all) => {
            const next = { ...all };
            if (action) next[key] = action;
            else delete next[key];
            return next;
        });

    const remove = async (key: string) => {
        if (!window.confirm(`Delete '${key}' from ${bucket}?\nThis cannot be undone.`)) return;
        setRowAction(key, { kind: 'delete', progress: null });
        try {
            await deleteObject(key);
            setObjects((list) => list.filter((o) => o.key !== key));
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setRowAction(key, null);
        }
    };

    const download = async (key: string) => {
        setRowAction(key, { kind: 'download', progress: null });
        try {
            await downloadObject(key, (progress) => setRowAction(key, { kind: 'download', progress }));
        } catch (e) {
            setError(errorMessage(e));
        } finally {
            setRowAction(key, null);
        }
    };

    const onDrop = (e: DragEvent<HTMLElement>) => {
        e.preventDefault();
        setDragging(false);
        uploadFiles(e.dataTransfer.files);
    };

    return (
        <main
            className={dragging ? 'dragging' : ''}
            onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
            }}
            onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
            onDrop={onDrop}
        >
            <header>
                <h1>
                    Bucket{' '}
                    {bucket ? (
                        <span className="bucket">{bucket}</span>
                    ) : (
                        <span className="skeleton skeleton-text" style={{ width: 120 }} aria-hidden="true" />
                    )}
                </h1>
                <div className="actions">
                    <label className="button primary">
                        <UploadIcon />
                        Upload
                        <input
                            type="file"
                            multiple
                            hidden
                            onChange={(e) => {
                                uploadFiles(e.target.files);
                                e.target.value = '';
                            }}
                        />
                    </label>
                    <IconButton
                        label="Refresh"
                        icon={<RefreshIcon />}
                        busy={loading}
                        onClick={() => {
                            refresh();
                            loadUsage(true);
                        }}
                    />
                </div>
            </header>

            <div className="usage-grid">
                <UsageMeter
                    title="Storage"
                    loading={!loaded}
                    used={usedSize}
                    quota={quota}
                    hint="Set ARVAN_QUOTA_GB in .env to your plan size to see free and total space"
                />
                {usage?.traffic ? (
                    // Arvan's bucket API reports today's traffic only (it resets daily), so it is
                    // not compared with the monthly ARVAN_TRAFFIC_QUOTA_GB
                    <section className="usage" aria-label="Traffic">
                        <h2>Traffic today</h2>
                        <dl className="usage-stats">
                            <div>
                                <dt>Download</dt>
                                <dd>{formatSize(usage.traffic.download)}</dd>
                            </div>
                            <div>
                                <dt>Upload</dt>
                                <dd>{formatSize(usage.traffic.upload)}</dd>
                            </div>
                            <div>
                                <dt>Monthly plan</dt>
                                <dd>{usage.trafficQuota ? formatSize(usage.trafficQuota) : '—'}</dd>
                            </div>
                        </dl>
                        <p className="muted usage-hint">
                            Month-to-date usage is not available from Arvan&apos;s bucket API yet
                            {usage.traffic.modified && <> · updated {formatDate(usage.traffic.modified)}</>}
                        </p>
                    </section>
                ) : (
                    <section className="usage" aria-label="Traffic">
                        <h2>Traffic</h2>
                        <p className={usageError ? 'error-text usage-hint' : 'muted usage-hint'}>
                            {usageError ||
                                (usage && !usage.configured
                                    ? 'Set ARVAN_API_KEY in .env (an Arvan panel API key) to see bucket traffic'
                                    : 'Loading…')}
                        </p>
                    </section>
                )}
            </div>

            {error && (
                <p className="error" role="alert">
                    {error}
                </p>
            )}

            {uploads.length > 0 && (
                <ul className="uploads">
                    {uploads.map((u) => (
                        <li key={u.id}>
                            <span className="key">{u.key}</span>
                            {u.error ? (
                                <>
                                    <span className="error-text">{u.error}</span>
                                    <button
                                        type="button"
                                        className="link"
                                        onClick={() =>
                                            setUploads((l) => l.filter((x) => x.id !== u.id))
                                        }
                                    >
                                        Dismiss
                                    </button>
                                </>
                            ) : (
                                <>
                                    <progress value={u.progress} max={1} />
                                    <span className="num">{Math.round(u.progress * 100)}%</span>
                                </>
                            )}
                        </li>
                    ))}
                </ul>
            )}

            <input
                type="search"
                className="filter"
                placeholder="Filter by name…"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
            />

            <table aria-busy={!loaded || undefined}>
                <thead>
                    <tr>
                        <th>
                            <button type="button" onClick={() => toggleSort('key')}>
                                Name{sortMark('key')}
                            </button>
                        </th>
                        <th className="num">
                            <button type="button" onClick={() => toggleSort('size')}>
                                Size{sortMark('size')}
                            </button>
                        </th>
                        <th>
                            <button type="button" onClick={() => toggleSort('modified')}>
                                Modified{sortMark('modified')}
                            </button>
                        </th>
                        <th aria-label="Actions" />
                    </tr>
                </thead>
                <tbody>
                    {!loaded && <TableSkeleton />}
                    {visible.map((o) => (
                        <tr key={o.key}>
                            <td className="key">{o.key}</td>
                            <td className="num">{formatSize(o.size)}</td>
                            <td>{formatDate(o.modified)}</td>
                            <td className="row-actions">
                                <IconButton
                                    label={`Download ${o.key}`}
                                    icon={<DownloadIcon />}
                                    busy={rowActions[o.key]?.kind === 'download'}
                                    progress={rowActions[o.key]?.progress}
                                    disabled={!!rowActions[o.key]}
                                    onClick={() => download(o.key)}
                                />
                                <IconButton
                                    label={`Delete ${o.key}`}
                                    className="danger"
                                    icon={<TrashIcon />}
                                    busy={rowActions[o.key]?.kind === 'delete'}
                                    disabled={!!rowActions[o.key]}
                                    onClick={() => remove(o.key)}
                                />
                            </td>
                        </tr>
                    ))}
                    {loaded && !loading && visible.length === 0 && (
                        <tr>
                            <td colSpan={4} className="empty">
                                {objects.length ? 'No files match the filter' : 'The bucket is empty'}
                            </td>
                        </tr>
                    )}
                </tbody>
                <tfoot>
                    <tr>
                        <td>{loaded ? `${visible.length} file(s)` : 'Loading files…'}</td>
                        <td className="num">{loaded ? formatSize(totalSize) : ''}</td>
                        <td colSpan={2} className="hint">
                            Drop files anywhere to upload
                        </td>
                    </tr>
                </tfoot>
            </table>
        </main>
    );
}
