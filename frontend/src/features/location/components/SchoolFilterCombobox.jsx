import { useEffect, useRef, useState } from 'react';
import { Building2, Check, ChevronDown, MapPin } from 'lucide-react';

export default function SchoolFilterCombobox({ schools = [], value = '', onChange }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  const selected = schools.find((s) => String(s.id) === String(value)) || null;
  const polygonCount = schools.filter((s) => s.has_polygon).length;

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function handleSelect(nextValue) {
    onChange(nextValue);
    setOpen(false);
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Filter by school"
        className="inline-flex h-8 min-h-8 max-w-[250px] items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 shadow-2xs transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <Building2 size={14} className="shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate">
          {selected ? selected.name : `All schools (${schools.length})`}
        </span>
        <ChevronDown
          size={14}
          className={`shrink-0 text-slate-400 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Schools"
          className="absolute left-0 top-full z-40 mt-1.5 w-[min(300px,calc(100vw-2rem))] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl ring-1 ring-slate-900/5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-3 py-2 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-700">DepEd Schools &amp; Offices</span>
            <span className="tabular-nums">
              {polygonCount}/{schools.length} mapped
            </span>
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5 space-y-0.5">
            <button
              type="button"
              role="option"
              aria-selected={!selected}
              onClick={() => handleSelect('')}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                !selected
                  ? 'bg-blue-50 font-semibold text-primary'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600">
                  <Building2 size={13} aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <span className="block truncate">All schools</span>
                  <span className="block text-[10px] font-normal text-slate-500">
                    {schools.length} {schools.length === 1 ? 'station' : 'stations'} in division
                  </span>
                </div>
              </div>
              {!selected && <Check size={14} className="shrink-0 text-primary" aria-hidden="true" />}
            </button>

            <div className="my-1 border-t border-slate-100" />

            {schools.map((school) => {
              const isSelected = String(school.id) === String(value);
              return (
                <button
                  key={school.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => handleSelect(String(school.id))}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-blue-50 font-semibold text-primary'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                        school.has_polygon
                          ? 'bg-blue-50 text-primary'
                          : 'bg-slate-100 text-slate-400'
                      }`}
                    >
                      <MapPin size={13} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <span className="block truncate">{school.name}</span>
                      <span className={`block text-[10px] font-medium ${school.has_polygon ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {school.has_polygon ? 'GeoJSON polygon active' : 'No polygon yet'}
                      </span>
                    </div>
                  </div>
                  {isSelected && <Check size={14} className="shrink-0 text-primary" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
