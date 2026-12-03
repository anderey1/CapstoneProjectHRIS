import { useState } from 'react';
import { ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';

export default function Pagination({ pagination, label = 'records' }) {
  const { page, count, pageSize = 10, hasNext, hasPrevious, setPage, isFetching, isError, retry } = pagination;
  const [jumpValue, setJumpValue] = useState('');

  const totalPages = Math.max(1, Math.ceil(count / pageSize));
  const start = count ? (page - 1) * pageSize + 1 : 0;
  const end = Math.min(page * pageSize, count);
  const progressPct = totalPages > 1 ? Math.round((page / totalPages) * 100) : 100;
  const pages = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter(value => value >= 1 && value <= totalPages)
    .sort((a, b) => a - b);

  const blocked = isFetching || isError;

  const navBtn =
    'inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-transparent text-slate-600 transition-colors hover:border-slate-200 hover:bg-slate-100 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:border-transparent disabled:hover:bg-transparent';

  const pageBtn =
    'inline-flex h-9 min-w-9 cursor-pointer items-center justify-center rounded-full px-2 text-xs font-medium tabular-nums text-slate-700 transition-colors hover:bg-blue-50 hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40';

  function handleJumpSubmit(event) {
    event.preventDefault();
    const parsed = parseInt(jumpValue, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= totalPages && parsed !== page) {
      setPage(parsed);
    }
    setJumpValue('');
  }

  return (
    <nav
      aria-label={`${label} pagination`}
      aria-busy={isFetching}
      className="relative border-t border-slate-200 bg-white px-4 py-3 sm:px-5"
    >
      {/* Subtle top progress hairline for multi-page datasets */}
      {totalPages > 1 && !isError && (
        <div className="absolute inset-x-0 top-0 h-0.5 bg-slate-100" aria-hidden="true">
          <div
            className="h-full bg-primary transition-[width] duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Left: Editorial record range */}
        {isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-2.5 text-xs text-red-800">
            <p className="font-medium">Could not load {label}.</p>
            <button
              type="button"
              onClick={() => retry()}
              disabled={isFetching}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-red-300 bg-red-50 px-3 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw aria-hidden="true" className="size-3.5" /> Retry
            </button>
          </div>
        ) : (
          <div role="status" aria-live="polite" aria-atomic="true" className="flex flex-wrap items-baseline gap-x-2 text-xs text-slate-600">
            <p>
              Showing{' '}
              {count > 0 ? (
                <>
                  <span className="font-semibold tabular-nums text-slate-900">
                    {start.toLocaleString()}-{end.toLocaleString()}
                  </span>{' '}
                  of{' '}
                </>
              ) : null}
              <span className="font-semibold tabular-nums text-slate-900">{count.toLocaleString()}</span> {label}
            </p>
            {isFetching ? (
              <span className="text-[11px] font-medium text-primary">Updating...</span>
            ) : totalPages > 1 ? (
              <span className="hidden text-[11px] text-slate-500 tabular-nums md:inline">
                (Page {page} of {totalPages})
              </span>
            ) : null}
          </div>
        )}

        {/* Right: Minimal circular controls (hidden when single page) */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous page"
                title="Previous page"
                className={navBtn}
                disabled={!hasPrevious || blocked}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft aria-hidden="true" className="size-4" />
              </button>

              <div className="hidden items-center gap-1 sm:flex">
                {pages.map((value, index) => (
                  <span key={value} className="inline-flex items-center gap-1">
                    {index > 0 && value - pages[index - 1] > 1 && (
                      <span aria-hidden="true" className="px-1 text-xs text-slate-400">...</span>
                    )}
                    {value === page ? (
                      <span
                        aria-current="page"
                        aria-label={`Page ${value}`}
                        className="inline-flex h-9 min-w-9 items-center justify-center rounded-full bg-primary px-2 text-xs font-semibold tabular-nums text-white shadow-xs ring-2 ring-[#fcd116]/75"
                      >
                        {value}
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Go to page ${value}`}
                        className={pageBtn}
                        disabled={blocked}
                        onClick={() => setPage(value)}
                      >
                        {value}
                      </button>
                    )}
                  </span>
                ))}
              </div>

              <span className="px-2 text-xs font-semibold tabular-nums text-slate-700 sm:hidden">
                {page} / {totalPages}
              </span>

              <button
                type="button"
                aria-label="Next page"
                title="Next page"
                className={navBtn}
                disabled={!hasNext || blocked}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight aria-hidden="true" className="size-4" />
              </button>
            </div>

            {totalPages > 5 && (
              <>
                <span className="hidden h-4 w-px bg-slate-200 sm:inline-block" aria-hidden="true" />
                <form onSubmit={handleJumpSubmit} className="hidden items-center gap-1.5 sm:flex">
                  <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600">
                    <span>Go to</span>
                    <input
                      type="number"
                      min={1}
                      max={totalPages}
                      inputMode="numeric"
                      placeholder={String(page)}
                      disabled={blocked}
                      value={jumpValue}
                      onChange={e => setJumpValue(e.target.value)}
                      className="h-8 w-12 rounded-md border border-slate-300 bg-slate-50 px-2 text-center text-xs tabular-nums text-slate-900 focus:border-primary focus:bg-white focus:outline-none disabled:opacity-50"
                    />
                  </label>
                </form>
              </>
            )}
          </div>
        )}
      </div>
    </nav>
  );
}
