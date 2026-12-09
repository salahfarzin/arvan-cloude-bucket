import type { ReactNode } from 'react';
import { formatSize } from './utils/format';

interface Props {
    title: string;
    used: number;
    quota: number | null;
    usedLabel?: string;
    freeLabel?: string;
    /** Shown under the stats when there is no quota */
    hint?: ReactNode;
    /** Extra line under the bar, e.g. upload traffic or last update */
    note?: ReactNode;
    /** Show placeholders instead of numbers */
    loading?: boolean;
}

export default function UsageMeter({
    title,
    used,
    quota,
    usedLabel = 'Used',
    freeLabel = 'Free',
    hint,
    note,
    loading = false,
}: Props) {
    const ratio = quota ? used / quota : 0;
    const free = quota ? Math.max(quota - used, 0) : null;
    let level = '';
    if (ratio >= 0.95) level = 'danger';
    else if (ratio >= 0.8) level = 'warn';

    if (loading) {
        return (
            <section className="usage" aria-label={title} aria-busy="true">
                <h2>{title}</h2>
                <dl className="usage-stats">
                    {[usedLabel, freeLabel, 'Total'].map((label) => (
                        <div key={label}>
                            <dt>{label}</dt>
                            <dd>
                                <span className="skeleton skeleton-text" style={{ width: 72 }} />
                            </dd>
                        </div>
                    ))}
                </dl>
            </section>
        );
    }

    return (
        <section className="usage" aria-label={title}>
            <h2>{title}</h2>
            <dl className="usage-stats">
                <div>
                    <dt>{usedLabel}</dt>
                    <dd>
                        {formatSize(used)}
                        {quota ? <small> {(ratio * 100).toFixed(1)}%</small> : null}
                    </dd>
                </div>
                <div>
                    <dt>{freeLabel}</dt>
                    <dd className={level}>{free !== null ? formatSize(free) : '—'}</dd>
                </div>
                <div>
                    <dt>Total</dt>
                    <dd>{quota ? formatSize(quota) : '—'}</dd>
                </div>
            </dl>
            {quota ? (
                <div
                    className={`usage-bar ${level}`}
                    role="meter"
                    aria-label={`${title} used`}
                    aria-valuemin={0}
                    aria-valuemax={quota}
                    aria-valuenow={used}
                >
                    <div style={{ width: `${Math.min(ratio * 100, 100)}%` }} />
                </div>
            ) : (
                hint && <p className="muted usage-hint">{hint}</p>
            )}
            {note && <p className="muted usage-hint">{note}</p>}
        </section>
    );
}
