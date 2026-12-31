import type { ReactNode } from "react";

export interface ListToolbarProps {
  search: ReactNode;
  filters?: ReactNode;
  actions?: ReactNode;
  chips?: ReactNode;
  status?: string;
}

export function ListToolbar({ search, filters, actions, chips, status }: ListToolbarProps) {
  return (
    <div data-list-toolbar="" className="flex flex-col gap-3 border-b border-rule p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-64 sm:max-w-[32rem]">{search}</div>
        {filters !== undefined && filters !== null ? (
          <div className="flex flex-wrap items-center gap-2">{filters}</div>
        ) : null}
        {actions !== undefined && actions !== null ? (
          <div className="ml-auto flex items-center gap-2">{actions}</div>
        ) : null}
      </div>
      {chips}
      <p role="status" aria-live="polite" className="sr-only">
        {status ?? ""}
      </p>
    </div>
  );
}
