import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  SortingState,
  useReactTable,
  VisibilityState,
} from '@tanstack/react-table';
import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, ChevronsUpDown, Inbox, Loader2, Search } from 'lucide-react';

export interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T, unknown>[];
  emptyMessage?: string;
  loading?: boolean;
  pageSize?: number;
  globalFilterPlaceholder?: string;
  toolbar?: ReactNode;
}

/**
 * Accessible TanStack Table wrapper: sort, filter, paginate, column visibility.
 * Used by admin list screens that need more than a plain HTML table.
 */
export function DataTable<T>({
  data,
  columns,
  emptyMessage = 'No rows.',
  loading = false,
  pageSize = 20,
  globalFilterPlaceholder = 'Filter…',
  toolbar,
}: DataTableProps<T>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter, columnVisibility },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
  });

  const pageCount = table.getPageCount();
  const pageIndex = table.getState().pagination.pageIndex;

  const visibilityControls = useMemo(
    () =>
      table.getAllLeafColumns().filter((c) => c.getCanHide()),
    [table],
  );

  return (
    <div className="data-table">
      <div className="data-table__toolbar">
        <label className="data-table__search">
          <Search size={16} aria-hidden />
          <span className="sr-only">Filter</span>
          <input
            type="search"
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
            placeholder={globalFilterPlaceholder}
            aria-label="Filter table"
          />
        </label>
        {visibilityControls.length > 1 && (
          <details>
            <summary className="data-table__columns-trigger">Columns</summary>
            <div className="data-table__columns">
              {visibilityControls.map((col) => (
                <label key={col.id} className="data-table__column">
                  <input
                    type="checkbox"
                    checked={col.getIsVisible()}
                    onChange={col.getToggleVisibilityHandler()}
                  />{' '}
                  {typeof col.columnDef.header === 'string' ? col.columnDef.header : col.id}
                </label>
              ))}
            </div>
          </details>
        )}
        {toolbar}
      </div>

      <div className="table-wrap" role="region" aria-label="Data table" tabIndex={0}>
        <table className="table">
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                {hg.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <th key={header.id} scope="col">
                      {header.isPlaceholder ? null : header.column.getCanSort() ? (
                        <button
                          type="button"
                          className="ghost small data-table__sort"
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {sorted === 'asc' ? <ChevronUp size={14} aria-hidden /> : sorted === 'desc' ? <ChevronDown size={14} aria-hidden /> : <ChevronsUpDown size={14} aria-hidden />}
                          <span className="sr-only">
                            {sorted === 'asc' ? 'sorted ascending' : sorted === 'desc' ? 'sorted descending' : 'sortable'}
                          </span>
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={columns.length} className="muted table-state" role="status">
                  <Loader2 size={18} aria-hidden className="spin" /> Loading…
                </td>
              </tr>
            ) : table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="muted table-state">
                  <Inbox size={20} aria-hidden />{' '}
                  {globalFilter ? `No rows match “${globalFilter}”.` : emptyMessage}
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pageCount > 1 && (
        <div className="data-table__pager">
          <button type="button" className="ghost small" onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
            Previous
          </button>
          <span className="muted">
            Page {pageIndex + 1} of {pageCount}
          </span>
          <button type="button" className="ghost small" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}
