import { useState } from 'react';
import type { ShelfSort } from '@terafolio/shared';
import { Button, Sheet } from '../../ui';
import { clearFilters, scheduleLabels, sortLabels, type Filters } from './library-utils';

type Props = {
  sort: ShelfSort;
  filters: Filters;
  onClose: () => void;
  apply: (sort: ShelfSort, filters: Filters) => void;
};
export function LibraryPreferences({ sort, filters, onClose, apply }: Props) {
  const [order, setOrder] = useState(sort);
  const [options, setOptions] = useState(filters);
  return (
    <Sheet
      isOpen
      title="Sortare și filtre"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      footer={
        <>
          <Button
            variant="ghost"
            onPress={() => {
              setOptions(clearFilters);
              setOrder('standard');
            }}
          >
            Resetează
          </Button>
          <Button variant="primary" onPress={() => apply(order, options)}>
            Aplică
          </Button>
        </>
      }
    >
      <div className="tf-arrange">
        <label>
          Ordonează după
          <select
            className="tf-input"
            value={order}
            onChange={(e) => setOrder(e.target.value as ShelfSort)}
          >
            {Object.entries(sortLabels).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <p className="muted">
          Pe raft, ține apăsat un dosar și mută-l pe altă poziție. Cu tastatura, folosește Alt + ←
          sau →.
        </p>
        <label>
          Programări
          <select
            className="tf-input"
            value={options.schedule}
            onChange={(e) =>
              setOptions({ ...options, schedule: e.target.value as Filters['schedule'] })
            }
          >
            {Object.entries(scheduleLabels).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={options.pinned}
            onChange={(e) => setOptions({ ...options, pinned: e.target.checked })}
          />
          Doar dosare marcate
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={options.drafts}
            onChange={(e) => setOptions({ ...options, drafts: e.target.checked })}
          />
          Cu ședințe în lucru
        </label>
      </div>
    </Sheet>
  );
}
