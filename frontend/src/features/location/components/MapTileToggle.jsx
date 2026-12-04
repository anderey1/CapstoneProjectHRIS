import { Layers } from 'lucide-react';
import { MAPLIBRE_STYLES } from '../utils/maplibreStyles';

export function MapStyleSwitcher({ value, onChange }) {
  return (
    <div
      role="group"
      aria-label="Map style"
      className="pointer-events-auto absolute right-3 top-3 z-20 inline-flex items-center gap-0.5 rounded-lg border border-slate-900/10 bg-white/90 p-1 shadow-md backdrop-blur-md"
    >
      <Layers size={13} className="ml-1.5 mr-1 text-slate-500" aria-hidden="true" />
      {Object.entries(MAPLIBRE_STYLES).map(([key, item]) => {
        const active = value === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(key)}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all focus-visible:outline-2 focus-visible:outline-primary ${
              active
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
