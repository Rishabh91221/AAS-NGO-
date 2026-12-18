import { confirmDialog, promptDialog } from '../dialogs';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import type { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '../components/DataTable';
import { api, messageFor, withStepUp } from '../api';
import type { ModuleConfig, Field, Action } from '../modules';
import { AttachmentsPanel } from './AttachmentsPanel';

type Row = Record<string, unknown>;

/** Generic list, create, edit and action screen driven by a module definition. */
export function ModuleScreen({ module, userRoles }: { module: ModuleConfig; userRoles: string[] }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useForm<Record<string, string>>({ defaultValues: {} });
  const { control, reset, handleSubmit, formState: { isDirty, isSubmitting } } = form;
  const [editing, setEditing] = useState<Row | null>(null);
  const [filesFor, setFilesFor] = useState<Row | null>(null);
  const [dynamicOptions, setDynamicOptions] = useState<Record<string, { value: string; label: string }[]>>({});

  const canWrite = !module.writeRoles || module.writeRoles.some((r) => userRoles.includes(r));
  const allowed = (roles?: string[]) => !roles || roles.some((r) => userRoles.includes(r));

  const load = useCallback(async () => {
    try {
      const data = await api.get<Record<string, Row[]>>(`${module.path}${module.listQuery ?? ''}`);
      setRows(data[module.listKey] ?? []);
    } catch (err) {
      setError(messageFor(err));
    }
  }, [module]);

  useEffect(() => {
    setError(null);
    setNotice(null);
    reset({});
    setEditing(null);
    setFilesFor(null);
    load();
  }, [load]);

  // Select lists that come from another part of the system (for example, approved templates).
  useEffect(() => {
    const sources = (module.create?.fields ?? []).filter((f) => f.optionsFrom);
    for (const f of sources) {
      const src = f.optionsFrom!;
      api
        .get<Record<string, Row[]>>(src.path)
        .then((data) => {
          const options = (data[src.list] ?? [])
            .filter((r) => (src.where ? src.where(r) : true))
            .map((r) => ({ value: String(r[src.value]), label: src.label(r) }));
          setDynamicOptions((prev) => ({ ...prev, [f.name]: options }));
        })
        .catch(() => setDynamicOptions((prev) => ({ ...prev, [f.name]: [] })));
    }
  }, [module]);

  function startEdit(row: Row) {
    if (!module.create) return;
    const prefilled: Record<string, string> = module.fromRow ? module.fromRow(row) : {};
    if (!module.fromRow) {
      for (const f of module.create.fields) {
        const v = row[f.name];
        prefilled[f.name] = v === null || v === undefined ? '' : String(v);
      }
    }
    reset(prefilled);
    setEditing(row);
    setNotice(null);
    setError(null);
  }

  function cancelEdit() {
    setEditing(null);
    reset({});
  }

  const save = handleSubmit(async (values) => {
    if (!module.create) return;
    setBusy(true);
    setError(null);
    try {
      const body = module.create.toBody
        ? module.create.toBody(values)
        : Object.fromEntries(module.create.fields.map((f) => [f.name, parseField(f, values[f.name] ?? '')]));
      if (editing) {
        await api.put(`${module.path}/${String(editing.id)}`, body);
        setNotice('Saved. The record is back in draft, so it needs approval again.');
        setEditing(null);
      } else {
        const createPath = module.create.path;
        const result = await withStepUp(() => api.post<Record<string, unknown>>(createPath, body));
        setNotice(noticeFor(result, 'Saved.'));
      }
      reset({});
      await load();
    } catch (err) {
      setError(messageFor(err));
    } finally {
      setBusy(false);
    }
  });

  async function runAction(row: Row, action: Action) {
    if (action.confirm && !await confirmDialog(action.confirm)) return;
    let body: unknown = action.body ? action.body(row) : undefined;
    if (action.promptReason) {
      const reason = await promptDialog(action.promptReason);
      if (!reason) return;
      body = { reason };
    }
    if (action.prompt) {
      const value = await promptDialog(action.prompt.label, action.prompt.default?.(row) ?? '');
      if (value === null || value.trim() === '') return;
      body = action.prompt.toBody(value.trim(), row);
    }
    setError(null);
    try {
      const result = await withStepUp(() =>
        action.method === 'PUT'
          ? api.put<Record<string, unknown>>(action.path(row), body)
          : api.post<Record<string, unknown>>(action.path(row), body),
      );
      setNotice(noticeFor(result, `${action.label}: done.`));
      await load();
    } catch (err) {
      setError(messageFor(err));
    }
  }

  const visibleActions = (row: Row) =>
    (module.actions ?? []).filter((a) => allowed(a.requiresRoles) && !a.hideWhen?.(row));
  const showActionColumn = Boolean(module.attachments) || (canWrite && Boolean(module.actions?.length || module.edit));

  function renderRowActions(row: Row) {
    if (!showActionColumn) return null;
    return (
      <>
            {module.attachments && (
              <button type="button" className="ghost small" onClick={() => setFilesFor(row)}>Files</button>
            )}
            {canWrite && module.edit && module.create && (
              <button type="button" className="ghost small" onClick={() => startEdit(row)}>Edit</button>
            )}
            {canWrite && visibleActions(row).map((a) => (
              <button key={a.label} type="button" className="ghost small" onClick={() => runAction(row, a)}>
                {a.label}
              </button>
            ))}
      </>
    );
  }

  const moduleColumns = useMemo<ColumnDef<Row, unknown>[]>(() => {
    const cols: ColumnDef<Row, unknown>[] = module.columns.map((c) => ({
      id: c.key,
      accessorFn: (row: Row) => row[c.key],
      header: c.label,
      cell: (info) => (c.format ? c.format(info.getValue(), info.row.original) : String(info.getValue() ?? '')),
    }));
    if (showActionColumn) {
      cols.push({
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        enableSorting: false,
        enableHiding: false,
        cell: (info) => <div className="actions-cell">{renderRowActions(info.row.original)}</div>,
      });
    }
    return cols;
    // Row actions read the current role and row state through renderRowActions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [module, showActionColumn, rows, canWrite]);

  return (
    <section>
      <h2>{module.title}</h2>
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="muted">{notice}</p>}

      <DataTable<Row>
        data={rows}
        columns={moduleColumns}
        emptyMessage="Nothing here yet."
        globalFilterPlaceholder={`Filter ${module.title.toLowerCase()}`}
      />

      {module.attachments && filesFor && (
        <AttachmentsPanel
          basePath={module.path}
          owner={filesFor}
          canWrite={canWrite}
          canApprove={userRoles.includes('admin')}
          canGenerate={Boolean(module.generate)}
          onChanged={() => load()}
        />
      )}

      {module.create && canWrite && (
        <form className="card form" onSubmit={save} noValidate>
          <h3>{editing ? 'Edit this record' : module.create.submitLabel}</h3>
          <div className="grid">
            {module.create.fields.map((f) => (
              <Controller
                key={f.name}
                name={f.name}
                control={control}
                rules={{ required: f.required ? 'This field is required.' : false }}
                render={({ field, fieldState }) => (
                  <>
                    <FieldInput
                      field={f}
                      options={f.options ?? dynamicOptions[f.name]}
                      value={field.value ?? ''}
                      onChange={(v) => field.onChange(v)}
                    />
                    {fieldState.error && <span className="field-error" role="alert">{fieldState.error.message}</span>}
                  </>
                )}
              />
            ))}
          </div>
          <div className="form-footer">
            <button type="submit" disabled={busy || isSubmitting}>
              {busy || isSubmitting ? 'Saving…' : editing ? 'Save changes' : module.create.submitLabel}
            </button>
            {isDirty && !busy && !isSubmitting && <span className="muted" role="status">Unsaved changes</span>}
          </div>
          {editing && <button type="button" className="ghost" onClick={cancelEdit}>Cancel</button>}
        </form>
      )}
    </section>
  );
}

function FieldInput({
  field,
  options,
  value,
  onChange,
}: {
  field: Field;
  options?: { value: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  const common = { id: `f-${field.name}`, required: field.required, value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return (
    <label>
      {field.label}
      {field.type === 'select' ? (
        <select {...common}>
          <option value="">Choose</option>
          {options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      ) : field.type === 'textarea' ? (
        <textarea rows={3} {...common} />
      ) : (
        <input type={field.type === 'datetime' ? 'datetime-local' : field.type ?? 'text'} {...common} />
      )}
    </label>
  );
}

/** Shows a one-time secret, or the number a document was issued under, otherwise the fallback text. */
function noticeFor(result: Record<string, unknown> | undefined, fallback: string): string {
  const pw = result?.temporaryPassword;
  if (typeof pw === 'string') return `Temporary password (shown once; share it securely and do not store it): ${pw}`;
  const number = result?.number;
  if (typeof number === 'string') return `Approved and issued as ${number}.`;
  return fallback;
}

function parseField(field: Field, raw: string): unknown {
  if (field.parse) return field.parse(raw);
  if (field.type === 'number') return raw === '' ? null : Number(raw);
  return raw === '' ? null : raw;
}
