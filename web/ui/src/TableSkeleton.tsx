// Placeholder rows shown while the file list loads for the first time.
// Widths vary per row so it reads as a list of names, not a grid of bars.
const NAME_WIDTHS = ['72%', '58%', '80%', '46%', '64%', '52%'];

export default function TableSkeleton({ rows = NAME_WIDTHS.length }: { rows?: number }) {
    return (
        <>
            {Array.from({ length: rows }, (_, i) => (
                <tr key={i} className="skeleton-row" aria-hidden="true">
                    <td>
                        <span className="skeleton" style={{ width: NAME_WIDTHS[i % NAME_WIDTHS.length] }} />
                    </td>
                    <td className="num">
                        <span className="skeleton" style={{ width: 56 }} />
                    </td>
                    <td>
                        <span className="skeleton" style={{ width: 132 }} />
                    </td>
                    <td className="row-actions">
                        <span className="skeleton skeleton-circle" />
                        <span className="skeleton skeleton-circle" />
                    </td>
                </tr>
            ))}
        </>
    );
}
