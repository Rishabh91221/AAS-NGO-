import { useEffect, useRef, useState } from 'react';
import { api } from '../api';

interface Hit {
  type: string;
  module: string;
  id: string;
  label: string;
  detail: string;
}

/** Search across every module the user can open. Results come from the server, already filtered by permission. */
export function GlobalSearch() {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    window.clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setHits([]);
      return;
    }
    timer.current = window.setTimeout(() => {
      api
        .get<{ results: Hit[] }>(`/api/search?q=${encodeURIComponent(q.trim())}`)
        .then((r) => setHits(r.results))
        .catch(() => setHits([]));
    }, 250);
    return () => window.clearTimeout(timer.current);
  }, [q]);

  function go(hit: Hit) {
    window.location.hash = `#/${hit.module}`;
    setOpen(false);
    setQ('');
  }

  return (
    <div className="search">
      <label className="sr-only" htmlFor="global-search">Search the admin</label>
      <input
        id="global-search"
        type="search"
        placeholder="Search pages, events, people…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
        autoComplete="off"
      />
      {open && hits.length > 0 && (
        <ul className="search-results" role="listbox" aria-label="Search results">
          {hits.map((h) => (
            <li key={`${h.module}-${h.id}`}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => go(h)}>
                <span className="muted">{h.type}</span> {h.label}
                {h.detail && <span className="muted"> · {h.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
