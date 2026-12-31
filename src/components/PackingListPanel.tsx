import { useMemo, useState } from 'react';
import { CheckCircle2, Circle, Plus, Trash2 } from 'lucide-react';
import type { GroupTrip, PackingCategory } from '../../shared/types.ts';

interface PackingListPanelProps {
  trip: GroupTrip;
  onAddItem: (payload: {
    label: string;
    category: PackingCategory;
    quantity: number;
    assigneePassengerId?: string | null;
    notes?: string;
  }) => Promise<void>;
  onUpdateItem: (
    itemId: string,
    payload: { packed?: boolean; assigneePassengerId?: string | null }
  ) => Promise<void>;
  onDeleteItem: (itemId: string) => Promise<void>;
}

const CATEGORIES: Array<{ key: 'all' | PackingCategory; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'gear', label: 'Gear' },
  { key: 'food', label: 'Food & Cooler' },
  { key: 'safety', label: 'Safety' },
  { key: 'essentials', label: 'Essentials' },
];

export function PackingListPanel({
  trip,
  onAddItem,
  onUpdateItem,
  onDeleteItem,
}: PackingListPanelProps) {
  const [filter, setFilter] = useState<'all' | PackingCategory>('all');
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<PackingCategory>('essentials');
  const [quantity, setQuantity] = useState(1);
  const [assigneeId, setAssigneeId] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const items = trip.packingItems ?? [];
  const filtered = useMemo(() => {
    if (filter === 'all') return items;
    return items.filter((i) => i.category === filter);
  }, [items, filter]);

  const packedCount = items.filter((i) => i.packed).length;

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim()) return;
    setBusy(true);
    try {
      await onAddItem({
        label: label.trim(),
        category,
        quantity,
        assigneePassengerId: assigneeId || null,
        notes: notes.trim() || undefined,
      });
      setLabel('');
      setQuantity(1);
      setNotes('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-6">
      <div className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#181B18]">
              Shared Packing List
            </h2>
            <p className="mt-0.5 text-xs text-[#585E59]">
              Coordinate coolers, gear, snacks, and safety items so nothing gets forgotten at pickup.
            </p>
          </div>
          <span className="font-mono text-xs font-medium text-[#0F5C4D] tabular-nums">
            {packedCount} / {items.length} packed
          </span>
        </div>

        {/* Add Form */}
        <form onSubmit={handleAdd} className="mt-5 grid grid-cols-1 gap-3 border-t border-[#E4E3DC] pt-5 sm:grid-cols-12">
          <input
            type="text"
            required
            placeholder="Item name (e.g. Folding chairs)"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm sm:col-span-4"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as PackingCategory)}
            aria-label="Category"
            className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-2.5 text-xs sm:col-span-2"
          >
            <option value="gear">Gear</option>
            <option value="food">Food &amp; Cooler</option>
            <option value="safety">Safety</option>
            <option value="essentials">Essentials</option>
          </select>
          <input
            type="number"
            min={1}
            max={99}
            value={quantity}
            onChange={(e) => setQuantity(Math.max(1, Number(e.target.value)))}
            aria-label="Quantity"
            className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-2.5 font-mono text-xs sm:col-span-1"
          />
          <select
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
            aria-label="Assign to passenger"
            className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-2.5 text-xs sm:col-span-3"
          >
            <option value="">Unclaimed</option>
            {trip.passengers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg bg-[#0F5C4D] px-3 text-xs font-medium text-white hover:bg-[#0B463A] sm:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Item
          </button>
          <input
            type="text"
            placeholder="Optional note (e.g. goes under coach)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="min-h-[38px] rounded-lg border border-[#E4E3DC] bg-[#FAFAF7] px-3 text-xs sm:col-span-12"
          />
        </form>
      </div>

      <div className="overflow-hidden rounded-2xl border border-[#E4E3DC] bg-white">
        <div className="flex flex-wrap items-center gap-1 border-b border-[#E4E3DC] px-6 py-3">
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setFilter(c.key)}
              className={`min-h-[32px] rounded-md px-3 text-xs font-medium transition-colors ${
                filter === c.key
                  ? 'bg-[#E7F2EE] text-[#0F5C4D]'
                  : 'text-[#585E59] hover:bg-[#EFEFE9] hover:text-[#181B18]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-[#585E59]">
            No packing items in this category yet.
          </div>
        ) : (
          <div className="divide-y divide-[#E4E3DC]">
            {filtered.map((item) => (
              <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => void onUpdateItem(item.id, { packed: !item.packed })}
                    className="mt-0.5 text-[#0F5C4D]"
                    aria-label={`Mark ${item.label} as ${item.packed ? 'not packed' : 'packed'}`}
                  >
                    {item.packed ? (
                      <CheckCircle2 className="h-5 w-5 text-[#15803D]" />
                    ) : (
                      <Circle className="h-5 w-5 text-[#B5B8B4]" />
                    )}
                  </button>
                  <div>
                    <p
                      className={`text-sm font-medium ${
                        item.packed ? 'text-[#585E59] line-through' : 'text-[#181B18]'
                      }`}
                    >
                      {item.label}{' '}
                      <span className="font-mono text-xs text-[#585E59] tabular-nums">
                        ×{item.quantity}
                      </span>
                    </p>
                    <p className="text-xs text-[#585E59] capitalize">
                      {item.category}
                      {item.notes ? ` · ${item.notes}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={item.assigneePassengerId ?? ''}
                    aria-label={`Assignee for ${item.label}`}
                    onChange={(e) =>
                      void onUpdateItem(item.id, {
                        assigneePassengerId: e.target.value || null,
                      })
                    }
                    className="min-h-[34px] rounded-lg border border-[#E4E3DC] bg-white px-2.5 text-xs text-[#181B18]"
                  >
                    <option value="">Unclaimed</option>
                    {trip.passengers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void onDeleteItem(item.id)}
                    aria-label={`Delete ${item.label}`}
                    className="rounded-lg p-1.5 text-[#585E59] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
