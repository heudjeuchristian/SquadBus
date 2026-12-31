import { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import type { GroupTrip, PaymentMode, Route } from '../../shared/types.ts';

interface TripSettingsModalProps {
  open: boolean;
  trip: GroupTrip;
  route: Route;
  onClose: () => void;
  onSave: (payload: {
    name?: string;
    occasion?: string;
    departureId?: string;
    seatHoldDeadline?: string;
    paymentMode?: PaymentMode;
    returnLeg?: { enabled: boolean; departureId: string; departureDate: string } | null;
  }) => Promise<void>;
  onDelete: () => Promise<void>;
}

function toDatetimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function TripSettingsModal({
  open,
  trip,
  route,
  onClose,
  onSave,
  onDelete,
}: TripSettingsModalProps) {
  const [name, setName] = useState(trip.name);
  const [occasion, setOccasion] = useState(trip.occasion);
  const [departureId, setDepartureId] = useState(trip.departureId);
  const [deadlineLocal, setDeadlineLocal] = useState(toDatetimeLocalValue(trip.seatHoldDeadline));
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(trip.paymentMode);
  const [includeReturn, setIncludeReturn] = useState(Boolean(trip.returnLeg?.enabled));
  const [returnDepartureId, setReturnDepartureId] = useState(
    trip.returnLeg?.departureId || route.departures[route.departures.length - 1]?.id || route.departures[0]?.id || ''
  );
  const [returnDate, setReturnDate] = useState(trip.returnLeg?.departureDate || trip.departureDate);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(trip.name);
    setOccasion(trip.occasion);
    setDepartureId(trip.departureId);
    setDeadlineLocal(toDatetimeLocalValue(trip.seatHoldDeadline));
    setPaymentMode(trip.paymentMode);
    setIncludeReturn(Boolean(trip.returnLeg?.enabled));
    setReturnDepartureId(
      trip.returnLeg?.departureId ||
        route.departures[route.departures.length - 1]?.id ||
        route.departures[0]?.id ||
        ''
    );
    setReturnDate(trip.returnLeg?.departureDate || trip.departureDate);
    setConfirmDelete(false);
    setError(null);
  }, [open, trip, route]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Trip name must be at least 2 characters.');
      return;
    }
    let seatHoldDeadline: string | undefined;
    if (deadlineLocal) {
      const parsed = new Date(deadlineLocal);
      if (Number.isNaN(parsed.getTime())) {
        setError('Please enter a valid seat-hold deadline.');
        return;
      }
      seatHoldDeadline = parsed.toISOString();
    }
    setBusy(true);
    try {
      await onSave({
        name: name.trim(),
        occasion: occasion.trim() || 'Group Trip',
        departureId,
        seatHoldDeadline,
        paymentMode,
        returnLeg: includeReturn
          ? {
              enabled: true,
              departureId: returnDepartureId || route.departures[0].id,
              departureDate: returnDate || trip.departureDate,
            }
          : null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save trip settings.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    setError(null);
    try {
      await onDelete();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete trip.');
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181B18]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trip-settings-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E4E3DC] bg-white p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 id="trip-settings-title" className="font-display text-xl font-semibold text-[#181B18]">
              Trip Settings
            </h2>
            <p className="text-xs text-[#585E59]">{route.title}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-[#585E59] hover:bg-[#EFEFE9]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#181B18]">Trip Name</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#181B18]">Occasion</span>
              <input
                type="text"
                maxLength={50}
                value={occasion}
                onChange={(e) => setOccasion(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
            </label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#181B18]">Outbound Departure</span>
              <select
                value={departureId}
                onChange={(e) => setDepartureId(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
              >
                {route.departures.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label} ({d.busNumber})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#181B18]">Seat-Hold Deadline</span>
              <input
                type="datetime-local"
                value={deadlineLocal}
                onChange={(e) => setDeadlineLocal(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
            </label>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-medium text-[#181B18]">Payment Mode</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'individual', label: 'Everyone Pays Share' },
                  { id: 'organizer_pays_all', label: 'Organizer Pays All' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaymentMode(opt.id)}
                  className={`min-h-[38px] rounded-lg border px-3 text-xs font-medium ${
                    paymentMode === opt.id
                      ? 'border-[#0F5C4D] bg-[#E7F2EE] text-[#0F5C4D]'
                      : 'border-[#E4E3DC] bg-white text-[#585E59]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-[#E4E3DC] bg-[#FAFAF7] p-4">
            <label className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-[#181B18]">Round-Trip Return Leg</span>
              <input
                type="checkbox"
                checked={includeReturn}
                onChange={(e) => setIncludeReturn(e.target.checked)}
                className="h-4 w-4 accent-[#0F5C4D]"
              />
            </label>
            {includeReturn && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#585E59]">Return Date</span>
                  <input
                    type="date"
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="min-h-[38px] w-full rounded-lg border border-[#E4E3DC] bg-white px-2.5 text-xs"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#585E59]">Return Departure</span>
                  <select
                    value={returnDepartureId}
                    onChange={(e) => setReturnDepartureId(e.target.value)}
                    className="min-h-[38px] w-full rounded-lg border border-[#E4E3DC] bg-white px-2.5 text-xs"
                  >
                    {route.departures.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-4 text-xs font-medium text-[#585E59]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] rounded-lg bg-[#0F5C4D] px-5 text-xs font-medium text-white hover:bg-[#0B463A] disabled:opacity-50"
            >
              {busy ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>

        <div className="mt-6 border-t border-[#E4E3DC] pt-5">
          {!confirmDelete ? (
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-[#181B18]">Delete this trip</p>
                <p className="text-[11px] text-[#585E59]">
                  Permanently removes this trip, manifest, seats, polls, and ledger.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-[#B91C1C]/35 px-3 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Trip
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#B91C1C]/35 bg-[#FEF2F2] p-3.5">
              <p className="text-xs font-medium text-[#B91C1C]">
                Delete &ldquo;{trip.name}&rdquo; permanently? This cannot be undone.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[34px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs font-medium text-[#585E59]"
                >
                  Keep Trip
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={busy}
                  className="min-h-[34px] rounded-lg bg-[#B91C1C] px-3 text-xs font-medium text-white disabled:opacity-50"
                >
                  {busy ? 'Deleting…' : 'Confirm Delete'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
