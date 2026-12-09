import type { ButtonHTMLAttributes, ReactNode, SVGProps } from 'react';

// Inline 24×24 stroke icons that inherit the text colour (currentColor)
function Svg({ children, ...props }: SVGProps<SVGSVGElement>) {
    return (
        <svg
            className="icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
            {...props}
        >
            {children}
        </svg>
    );
}

export const RefreshIcon = () => (
    <Svg>
        <path d="M21 12a9 9 0 1 1-2.64-6.36" />
        <path d="M21 3v6h-6" />
    </Svg>
);

export const DownloadIcon = () => (
    <Svg>
        <path d="M12 3v12" />
        <path d="m7 10 5 5 5-5" />
        <path d="M5 21h14" />
    </Svg>
);

export const UploadIcon = () => (
    <Svg>
        <path d="M12 21V9" />
        <path d="m7 14 5-5 5 5" />
        <path d="M5 3h14" />
    </Svg>
);

export const TrashIcon = () => (
    <Svg>
        <path d="M4 7h16" />
        <path d="M10 11v6M14 11v6" />
        <path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13" />
        <path d="M9 7V4h6v3" />
    </Svg>
);

/** Indeterminate spinner */
export const Spinner = () => (
    <Svg className="icon spinner">
        <circle cx="12" cy="12" r="9" opacity="0.25" />
        <path d="M21 12a9 9 0 0 0-9-9" />
    </Svg>
);

const RING_R = 9;
const RING_LEN = 2 * Math.PI * RING_R;

/** Determinate progress ring, value from 0 to 1 */
export const ProgressRing = ({ value }: { value: number }) => (
    <Svg className="icon">
        <circle cx="12" cy="12" r={RING_R} opacity="0.25" />
        <circle
            cx="12"
            cy="12"
            r={RING_R}
            strokeDasharray={RING_LEN}
            strokeDashoffset={RING_LEN * (1 - Math.min(Math.max(value, 0), 1))}
            transform="rotate(-90 12 12)"
        />
    </Svg>
);

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
    /** Accessible name, also shown as the tooltip */
    label: string;
    icon: ReactNode;
    /** While true the button is disabled and shows progress instead of the icon */
    busy?: boolean;
    /** 0–1 for a progress ring; null/undefined for a spinner */
    progress?: number | null;
}

export function IconButton({
    label,
    icon,
    busy = false,
    progress,
    className = '',
    disabled,
    ...props
}: IconButtonProps) {
    let content = icon;
    if (busy) content = progress == null ? <Spinner /> : <ProgressRing value={progress} />;
    return (
        <button
            type="button"
            className={`icon-button ${className}`.trim()}
            aria-label={label}
            title={busy && progress != null ? `${label} ${Math.round(progress * 100)}%` : label}
            aria-busy={busy || undefined}
            {...props}
            disabled={busy || disabled}
        >
            {content}
        </button>
    );
}
