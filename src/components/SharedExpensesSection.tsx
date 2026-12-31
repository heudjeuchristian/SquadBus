import { useMemo, useState } from 'react';
import { ArrowRight, Plus, Trash2 } from 'lucide-react';
import type { ExpenseCategory, GroupTrip } from '../../shared/types.ts';
import { computeSharedExpensesSummary, formatCurrency } from '../../shared/pricing.ts';

interface SharedExpensesSectionProps {
  trip: GroupTrip;
  onAddExpense: (payload: {
    title: string;
    category: ExpenseCategory;
    paidByPassengerId: string;
    amountUsd: number;
    splitPassengerIds: string[];
    notes?: string;
  }) => Promise<void>;
  onDeleteExpense: (expId: string) => Promise<void>;
}

export function SharedExpensesSection({
  trip,
  onAddExpense,
  onDeleteExpense,
}: SharedExpensesSectionProps) {
  const summary = useMemo(() => computeSharedExpensesSummary(trip), [trip]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ExpenseCategory>('lodging');
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState(trip.passengers[0]?.id ?? '');
  const [splitIds, setSplitIds] = useState<string[]>(() => trip.passengers.map((p) => p.id));
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const nameMap = useMemo(
    () => new Map(trip.passengers.map((p) => [p.id, p.name])),
    [trip.passengers]
  );

  function toggleSplit(pid: string) {
    setSplitIds((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]
    );
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const numeric = Number(amount);
    if (!title.trim() || !Number.isFinite(numeric) || numeric <= 0 || splitIds.length === 0) return;
    setBusy(true);
    try {
      await onAddExpense({
        title: title.trim(),
        category,
        paidByPassengerId: paidBy || trip.passengers[0].id,
        amountUsd: numeric,
        splitPassengerIds: splitIds,
        notes: notes.trim() || undefined,
      });
      setTitle('');
      setAmount('');
      setNotes('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Add Shared Expense */}
      <form onSubmit={handleAdd} className="space-y-4 rounded-2xl border border-[#E4E3DC] bg-white p-6">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#181B18]">
            Log Shared Trip Expense
          </h2>
          <p className="mt-0.5 text-xs text-[#585E59]">
            Track Airbnb deposits, groceries, park passes, or group tickets alongside bus fares.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <input
            type="text"
            required
            placeholder="Expense title (e.g. Cabin groceries)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm sm:col-span-4"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
            aria-label="Category"
            className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-2.5 text-xs sm:col-span-2"
          >
            <option value="lodging">Lodging</option>
            <option value="food">Food &amp; Drinks</option>
            <option value="tickets">Tickets / Passes</option>
            <option value="supplies">Supplies</option>
            <option value="other">Other</option>
          </select>
          <input
            type="number"
            required
            min={0.01}
            step="0.01"
            placeholder="Amount ($)"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 font-mono text-sm sm:col-span-2"
          />
          <select
            value={paidBy}
            onChange={(e) => setPaidBy(e.target.value)}
            aria-label="Paid by"
            className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-2.5 text-xs sm:col-span-2"
          >
            {trip.passengers.map((p) => (
              <option key={p.id} value={p.id}>
                Paid by {p.name.split(' ')[0]}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={busy || splitIds.length === 0}
            className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg bg-[#0F5C4D] px-3 text-xs font-medium text-white hover:bg-[#0B463A] disabled:opacity-50 sm:col-span-2"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Expense
          </button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-[#585E59]">
            <span>Split equally among ({splitIds.length} selected):</span>
            <button
              type="button"
              onClick={() =>
                setSplitIds(
                  splitIds.length === trip.passengers.length
                    ? [trip.passengers[0]?.id].filter(Boolean)
                    : trip.passengers.map((p) => p.id)
                )
              }
              className="font-medium text-[#0F5C4D] hover:underline"
            >
              {splitIds.length === trip.passengers.length ? 'Select one' : 'Select all'}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {trip.passengers.map((p) => {
              const active = splitIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => toggleSplit(p.id)}
                  className={`min-h-[30px] rounded-md border px-2.5 text-xs transition-colors ${
                    active
                      ? 'border-[#0F5C4D] bg-[#E7F2EE] font-medium text-[#0F5C4D]'
                      : 'border-[#E4E3DC] bg-white text-[#585E59]'
                  }`}
                >
                  {p.name.split(' ')[0]}
                </button>
              );
            })}
          </div>
        </div>
      </form>

      {/* Settlement Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-[#E4E3DC] bg-white p-6 lg:col-span-5">
          <p className="text-xs text-[#585E59]">Total Non-Bus Shared Costs</p>
          <p className="mt-1 font-mono text-3xl font-semibold text-[#181B18] tabular-nums">
            {formatCurrency(summary.totalSharedUsd)}
          </p>

          <div className="mt-5 border-t border-[#E4E3DC] pt-4">
            <h3 className="font-display text-sm font-semibold text-[#181B18]">
              Suggested Settlements
            </h3>
            {summary.settlements.length === 0 ? (
              <p className="mt-2 text-xs text-[#585E59]">Everyone is settled up.</p>
            ) : (
              <ul className="mt-3 divide-y divide-[#E4E3DC]">
                {summary.settlements.map((s, idx) => (
                  <li key={idx} className="flex items-center justify-between py-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-[#181B18]">
                      <strong>{s.fromName.split(' ')[0]}</strong>
                      <ArrowRight className="h-3 w-3 text-[#0F5C4D]" />
                      <strong>{s.toName.split(' ')[0]}</strong>
                    </span>
                    <span className="font-mono font-semibold text-[#0F5C4D] tabular-nums">
                      {formatCurrency(s.amountUsd)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-[#E4E3DC] bg-white lg:col-span-7">
          <div className="border-b border-[#E4E3DC] px-6 py-4">
            <h3 className="font-display text-base font-semibold text-[#181B18]">
              Expense Log
            </h3>
          </div>
          {(trip.sharedExpenses ?? []).length === 0 ? (
            <p className="px-6 py-10 text-center text-sm text-[#585E59]">
              No shared expenses logged yet.
            </p>
          ) : (
            <div className="divide-y divide-[#E4E3DC]">
              {trip.sharedExpenses.map((exp) => (
                <div key={exp.id} className="flex items-start justify-between gap-3 px-6 py-4">
                  <div>
                    <p className="font-medium text-[#181B18]">{exp.title}</p>
                    <p className="mt-0.5 text-xs text-[#585E59] capitalize">
                      {exp.category} · Paid by {nameMap.get(exp.paidByPassengerId) ?? 'Member'} · Split{' '}
                      {exp.splitPassengerIds.length} ways (
                      <span className="font-mono tabular-nums">
                        {formatCurrency(exp.amountUsd / Math.max(1, exp.splitPassengerIds.length))}
                      </span>{' '}
                      each)
                    </p>
                    {exp.notes && <p className="mt-0.5 text-xs text-[#585E59]">{exp.notes}</p>}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-semibold text-[#181B18] tabular-nums">
                      {formatCurrency(exp.amountUsd)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onDeleteExpense(exp.id)}
                      aria-label={`Delete ${exp.title}`}
                      className="rounded p-1 text-[#585E59] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
