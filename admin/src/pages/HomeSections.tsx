// The Home sections editor. One generic screen draws every homepage list from its description,
// which the server sends with the site settings (see HOME_LIST_SPECS in src/site/home-lists.ts).
// Each list is a card: add, reorder and remove items, and fill in each field in English and Hindi.

type Bi = { en: string; hi: string };

export type HomeField =
  | { key: string; kind: 'bi'; label: string; max: number; required: boolean }
  | { key: string; kind: 'text'; label: string; max: number }
  | { key: string; kind: 'int'; label: string; min: number; max: number }
  | { key: string; kind: 'choice'; label: string; choices: string[]; choiceLabels: Record<string, string> };

export interface HomeListSpec {
  key: string;
  title: string;
  hint: string;
  max: number;
  itemLabel: string;
  fields: HomeField[];
}

export type HomeItem = Record<string, unknown>;
export type HomeLists = Record<string, HomeItem[]>;

const blankBi = (): Bi => ({ en: '', hi: '' });

function newItem(spec: HomeListSpec): HomeItem {
  const item: HomeItem = {};
  for (const f of spec.fields) {
    if (f.kind === 'bi') item[f.key] = blankBi();
    else if (f.kind === 'int') item[f.key] = f.min;
    else if (f.kind === 'choice') item[f.key] = f.choices[0] ?? '';
    else item[f.key] = '';
  }
  return item;
}

const biOf = (item: HomeItem, key: string): Bi => {
  const v = item[key];
  return v && typeof v === 'object' ? (v as Bi) : blankBi();
};

const choiceText = (f: Extract<HomeField, { kind: 'choice' }>, value: string) => f.choiceLabels[value] ?? capitalise(value);
const capitalise = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function HomeSections({
  specs,
  lists,
  onChange,
}: {
  specs: HomeListSpec[];
  lists: HomeLists;
  onChange: (next: HomeLists) => void;
}) {
  const setList = (key: string, items: HomeItem[]) => onChange({ ...lists, [key]: items });

  return (
    <div className="home-sections">
      <div className="card">
        <h2 className="home-intro__title">Home page content</h2>
        <p className="muted">
          Each card below is one part of the public home page, in the order it appears.
        </p>
        <ul className="muted home-intro__steps">
          <li><strong>Add</strong> creates a new item.</li>
          <li><strong>Move up</strong> and <strong>Move down</strong> change the order.</li>
          <li><strong>Remove</strong> deletes an item.</li>
        </ul>
        <p className="muted">
          Changes are not public until they are sent for approval and published, like every other page.
        </p>
      </div>

      {specs.map((spec) => {
        const items = lists[spec.key] ?? [];
        const full = items.length >= spec.max;
        return (
          <section className="card home-list" key={spec.key} aria-labelledby={`home-${spec.key}`}>
            <header className="home-list__head">
              <h3 id={`home-${spec.key}`}>
                {spec.title} <span className="muted">({items.length} of {spec.max})</span>
              </h3>
              <p className="muted">{spec.hint}</p>
            </header>

            {items.length === 0 && <p className="muted">This section is empty. Select <strong>Add</strong> to create the first {spec.itemLabel.toLowerCase()}.</p>}

            {items.map((item, i) => (
              <fieldset className="home-item" key={i}>
                <legend>
                  {spec.itemLabel} {i + 1}
                </legend>
                {spec.fields.map((f) => {
                  if (f.kind === 'bi') {
                    const value = biOf(item, f.key);
                    const update = (next: Bi) => setList(spec.key, items.map((x, j) => (j === i ? { ...x, [f.key]: next } : x)));
                    return (
                      <div className="bi" key={f.key}>
                        <span className="home-item__label">{f.label}{f.required ? ' *' : ''}</span>
                        <label>
                          English
                          <input maxLength={f.max} value={value.en} onChange={(e) => update({ ...value, en: e.target.value })} />
                        </label>
                        <label>
                          Hindi (optional)
                          <input maxLength={f.max} value={value.hi} onChange={(e) => update({ ...value, hi: e.target.value })} />
                        </label>
                      </div>
                    );
                  }
                  const current = item[f.key];
                  const setValue = (v: unknown) => setList(spec.key, items.map((x, j) => (j === i ? { ...x, [f.key]: v } : x)));
                  if (f.kind === 'choice') {
                    return (
                      <label key={f.key} className="home-item__field">
                        {f.label}
                        <select value={String(current ?? '')} onChange={(e) => setValue(e.target.value)}>
                          {f.choices.map((c) => (
                            <option key={c} value={c}>
                              {choiceText(f, c)}
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  }
                  if (f.kind === 'int') {
                    return (
                      <label key={f.key} className="home-item__field">
                        {f.label}
                        <input
                          type="number"
                          min={f.min}
                          max={f.max}
                          value={Number(current ?? f.min)}
                          onChange={(e) => setValue(e.target.value === '' ? f.min : Number(e.target.value))}
                        />
                      </label>
                    );
                  }
                  return (
                    <label key={f.key} className="home-item__field">
                      {f.label}
                      <input maxLength={f.max} value={String(current ?? '')} onChange={(e) => setValue(e.target.value)} />
                    </label>
                  );
                })}
                <div className="actions">
                  <button type="button" className="ghost" disabled={i === 0} onClick={() => setList(spec.key, move(items, i, -1))}>
                    Move up
                  </button>
                  <button type="button" className="ghost" disabled={i === items.length - 1} onClick={() => setList(spec.key, move(items, i, 1))}>
                    Move down
                  </button>
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      if (window.confirm(`Remove ${spec.itemLabel.toLowerCase()} ${i + 1}?`)) setList(spec.key, items.filter((_, j) => j !== i));
                    }}
                  >
                    Remove
                  </button>
                </div>
              </fieldset>
            ))}

            <div className="actions">
              <button type="button" disabled={full} onClick={() => setList(spec.key, [...items, newItem(spec)])}>
                {full ? `Limit of ${spec.max} reached` : `Add ${spec.itemLabel.toLowerCase()}`}
              </button>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function move(items: HomeItem[], i: number, by: number): HomeItem[] {
  const j = i + by;
  if (j < 0 || j >= items.length) return items;
  const next = [...items];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}
