import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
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
  const [status, setStatus] = useState<'idle' | 'loading' | 'results' | 'empty' | 'error'>('idle');
  const [activeIndex, setActiveIndex] = useState(-1);
  const timer = useRef<number | undefined>(undefined);
  const requestId = useRef(0);

  useEffect(() => {
    const request = ++requestId.current;
    window.clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setHits([]);
      setStatus('idle');
      setActiveIndex(-1);
      return () => { window.clearTimeout(timer.current); };
    }
    setStatus('loading');
    setHits([]);
    setActiveIndex(-1);
    timer.current = window.setTimeout(() => {
      api
        .get<{ results: Hit[] }>(`/api/search?q=${encodeURIComponent(q.trim())}`)
        .then((r) => {
          if (request !== requestId.current) return;
          setHits(r.results);
          setStatus(r.results.length ? 'results' : 'empty');
        })
        .catch(() => {
          if (request !== requestId.current) return;
          setHits([]);
          setStatus('error');
        });
    }, 250);
    return () => {
      window.clearTimeout(timer.current);
      if (request === requestId.current) requestId.current += 1;
    };
  }, [q]);

  function go(hit: Hit) {
    window.location.hash = `#/${hit.module}`;
    setOpen(false);
    setQ('');
    setActiveIndex(-1);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' && hits.length) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (index + 1) % hits.length);
    } else if (event.key === 'ArrowUp' && hits.length) {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((index) => (index <= 0 ? hits.length - 1 : index - 1));
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      const hit = hits[activeIndex];
      if (hit) {
        event.preventDefault();
        go(hit);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    }
  }

  return (
    <div className="search">
      <label className="sr-only" htmlFor="global-search">Search the admin</label>
      <input
        id="global-search"
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-controls={open && status !== 'idle' ? 'global-search-results' : undefined}
        aria-expanded={open && status !== 'idle'}
        aria-activedescendant={activeIndex >= 0 ? `global-search-option-${activeIndex}` : undefined}
        placeholder="Search pages, events, people…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setActiveIndex(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => { setOpen(false); setActiveIndex(-1); }, 150)}
        onKeyDown={onKeyDown}
        autoComplete="off"
      />
      {open && status !== 'idle' && (
        <ul className="search-results admin-search-results" id="global-search-results" role="listbox" aria-label="Search results">
          {status === 'loading' && <li className="search-result-message" role="option" aria-disabled="true">Searching…</li>}
          {status === 'empty' && <li className="search-result-message" role="option" aria-disabled="true">No matching results.</li>}
          {status === 'error' && <li className="search-result-message" role="option" aria-disabled="true">Search is unavailable. Try again.</li>}
          {hits.map((h, index) => (
            <li
              key={`${h.module}-${h.id}`}
              id={`global-search-option-${index}`}
              role="option"
              aria-selected={activeIndex === index}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(h)}
            >
              <span className="muted">{h.type}</span> {h.label}
              {h.detail && <span className="muted"> · {h.detail}</span>}
            </li>
          ))}
        </ul>
      )}
      <span className="sr-only" role="status" aria-live="polite">
        {status === 'loading' ? 'Searching.' : status === 'empty' ? 'No matching results.' : status === 'error' ? 'Search is unavailable. Try again.' : status === 'results' ? `${hits.length} results.` : ''}
      </span>
    </div>
  );
}
