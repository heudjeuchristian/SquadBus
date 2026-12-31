import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { BusLayout, GroupTrip, PaymentMode, Route } from '../../shared/types.ts';
import { formatCurrency, formatDuration, getRouteBaseFare } from '../../shared/pricing.ts';

interface CreateTripModalProps {
  open: boolean;
  initialMode?: 'create' | 'join';
  routes: Route[];
  layouts: BusLayout[];
  defaultRouteId?: string;
  defaultDepartureId?: string;
  onClose: () => void;
  onCreate: (payload: {
    name: string;
    occasion: string;
    routeId: string;
    departureId: string;
    departureDate: string;
    organizerName: string;
    organizerEmail: string;
    organizerPhone: string;
    pickupStopId: string;
    paymentMode: PaymentMode;
    seatHoldHours: number;
    organizerNote: string;
    includeReturn?: boolean;
    returnDepartureId?: string;
    returnDepartureDate?: string;
  }) => Promise<void>;
  onJoinByCode: (code: string) => Promise<GroupTrip>;
}

function defaultFutureDate(daysAhead = 14): string {
  const dt = new Date(Date.now() + daysAhead * 86400 * 1000);
  return dt.toISOString().slice(0, 10);
}

export function CreateTripModal({
  open,
  initialMode = 'create',
  routes,
  layouts,
  defaultRouteId,
  defaultDepartureId,
  onClose,
  onCreate,
  onJoinByCode,
}: CreateTripModalProps) {
  const [mode, setMode] = useState<'create' | 'join'>(initialMode);
  const [routeId, setRouteId] = useState(defaultRouteId || routes[0]?.id || '');
  const [departureId, setDepartureId] = useState(defaultDepartureId || '');
  const [departureDate, setDepartureDate] = useState(defaultFutureDate(14));
  const [includeReturn, setIncludeReturn] = useState(true);
  const [returnDepartureDate, setReturnDepartureDate] = useState(defaultFutureDate(16));
  const [returnDepartureId, setReturnDepartureId] = useState('');
  const [name, setName] = useState('');
  const [occasion, setOccasion] = useState('Weekend Getaway');
  const [organizerName, setOrganizerName] = useState('');
  const [organizerEmail, setOrganizerEmail] = useState('');
  const [organizerPhone, setOrganizerPhone] = useState('');
  const [pickupStopId, setPickupStopId] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('individual');
  const [seatHoldHours, setSeatHoldHours] = useState(48);
  const [organizerNote, setOrganizerNote] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError(null);
    const nextRouteId = defaultRouteId || routes[0]?.id || '';
    setRouteId(nextRouteId);
    const route = routes.find((r) => r.id === nextRouteId);
    if (route) {
      setDepartureId(
        defaultDepartureId && route.departures.some((d) => d.id === defaultDepartureId)
          ? defaultDepartureId
          : route.departures[0]?.id ?? ''
      );
      setReturnDepartureId(route.departures[route.departures.length - 1]?.id ?? '');
      setPickupStopId(route.pickupStops[0]?.id ?? '');
    }
  }, [open, initialMode, defaultRouteId, defaultDepartureId, routes]);

  const activeRoute = routes.find((r) => r.id === routeId) ?? routes[0];
  const activeLayout = layouts.find((l) => l.id === activeRoute?.layoutId);
  const activeFare = activeRoute ? getRouteBaseFare(activeRoute, departureId) : 0;
  const returnFare =
    includeReturn && activeRoute ? getRouteBaseFare(activeRoute, returnDepartureId) : 0;

  if (!open) return null;

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRoute) return;
    setError(null);
    setSubmitting(true);
    try {
      await onCreate({
        name: name.trim(),
        occasion: occasion.trim() || 'Group Trip',
        routeId: activeRoute.id,
        departureId: departureId || activeRoute.departures[0].id,
        departureDate,
        organizerName: organizerName.trim(),
        organizerEmail: organizerEmail.trim(),
        organizerPhone: organizerPhone.trim(),
        pickupStopId: pickupStopId || activeRoute.pickupStops[0].id,
        paymentMode,
        seatHoldHours,
        organizerNote: organizerNote.trim(),
        includeReturn,
        returnDepartureId: includeReturn
          ? returnDepartureId || activeRoute.departures[activeRoute.departures.length - 1].id
          : undefined,
        returnDepartureDate: includeReturn ? returnDepartureDate : undefined,
      });
      setName('');
      setOrganizerNote('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create trip.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleJoinSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!inviteCode.trim()) {
      setError('Enter a 6-character invite code (for example, NAPA30 or TAHOE9).');
      return;
    }
    setSubmitting(true);
    try {
      await onJoinByCode(inviteCode.trim());
      setInviteCode('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invite code not found.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181B18]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trip-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#E4E3DC] bg-white">
        <div className="flex items-center justify-between border-b border-[#E4E3DC] px-6 py-4">
          <h2 id="trip-modal-title" className="font-display text-xl font-semibold text-[#181B18]">
            {mode === 'create' ? 'Start a New Group Trip' : 'Join a Group Trip'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-[#585E59] hover:bg-[#EFEFE9]"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-6 pt-5">
          <div className="inline-flex rounded-lg bg-[#EFEFE9] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('create');
                setError(null);
              }}
              className={`min-h-[36px] rounded-md px-4 text-xs font-medium ${
                mode === 'create' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
              }`}
            >
              Create Trip Room
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('join');
                setError(null);
              }}
              className={`min-h-[36px] rounded-md px-4 text-xs font-medium ${
                mode === 'join' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
              }`}
            >
              Join by Invite Code
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-6 mt-4 rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-2.5 text-sm text-[#991B1B]">
            {error}
          </div>
        )}

        {mode === 'join' ? (
          <form onSubmit={handleJoinSubmit} className="space-y-5 p-6">
            <div>
              <label htmlFor="invite-code-input" className="block text-sm font-medium text-[#181B18]">
                Invite Code
              </label>
              <input
                id="invite-code-input"
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="e.g. NAPA30 or TAHOE9"
                className="mt-1.5 min-h-[44px] w-full rounded-lg border border-[#E4E3DC] px-3.5 font-mono text-base uppercase tracking-wider"
                autoFocus
              />
              <p className="mt-2 text-xs text-[#585E59]">
                Try <span className="font-mono font-medium text-[#181B18]">NAPA30</span> or{' '}
                <span className="font-mono font-medium text-[#181B18]">TAHOE9</span>.
              </p>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-lg border border-[#E4E3DC] px-4 text-sm font-medium text-[#181B18]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] rounded-lg bg-[#0F5C4D] px-5 text-sm font-medium text-white"
              >
                {submitting ? 'Opening Trip…' : 'Open Trip Room'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleCreateSubmit} className="space-y-5 p-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="trip-name" className="block text-sm font-medium text-[#181B18]">
                  Trip Name
                </label>
                <input
                  id="trip-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Alvarez Family Coastal Escape"
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] px-3 text-sm"
                />
              </div>

              <div>
                <label htmlFor="trip-route" className="block text-sm font-medium text-[#181B18]">
                  Route
                </label>
                <select
                  id="trip-route"
                  value={routeId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setRouteId(nextId);
                    const nextRoute = routes.find((r) => r.id === nextId);
                    if (nextRoute) {
                      setDepartureId(nextRoute.departures[0]?.id ?? '');
                      setReturnDepartureId(
                        nextRoute.departures[nextRoute.departures.length - 1]?.id ?? ''
                      );
                      setPickupStopId(nextRoute.pickupStops[0]?.id ?? '');
                    }
                  }}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                >
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="trip-departure" className="block text-sm font-medium text-[#181B18]">
                  Outbound Departure
                </label>
                <select
                  id="trip-departure"
                  value={departureId}
                  onChange={(e) => setDepartureId(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                >
                  {activeRoute?.departures.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label} ({d.busNumber})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="trip-date" className="block text-sm font-medium text-[#181B18]">
                  Outbound Date
                </label>
                <input
                  id="trip-date"
                  type="date"
                  required
                  value={departureDate}
                  onChange={(e) => setDepartureDate(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] px-3 font-mono text-sm"
                />
              </div>

              <div>
                <label htmlFor="trip-occasion" className="block text-sm font-medium text-[#181B18]">
                  Occasion
                </label>
                <input
                  id="trip-occasion"
                  type="text"
                  value={occasion}
                  onChange={(e) => setOccasion(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] px-3 text-sm"
                />
              </div>

              {/* Optional Round-Trip Return Leg */}
              <div className="space-y-3 rounded-xl bg-[#FAFAF7] p-4 sm:col-span-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-[#181B18]">
                  <input
                    type="checkbox"
                    checked={includeReturn}
                    onChange={(e) => setIncludeReturn(e.target.checked)}
                    className="accent-[#0F5C4D]"
                  />
                  Include round-trip return leg (separate seat chart &amp; return bus)
                </label>
                {includeReturn && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="ret-date" className="block text-xs font-medium text-[#585E59]">
                        Return Date
                      </label>
                      <input
                        id="ret-date"
                        type="date"
                        required
                        value={returnDepartureDate}
                        onChange={(e) => setReturnDepartureDate(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="ret-dep" className="block text-xs font-medium text-[#585E59]">
                        Return Time
                      </label>
                      <select
                        id="ret-dep"
                        value={returnDepartureId}
                        onChange={(e) => setReturnDepartureId(e.target.value)}
                        className="mt-1 min-h-[38px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs"
                      >
                        {activeRoute?.departures.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
                {activeRoute && (
                  <p className="text-xs text-[#585E59]">
                    {activeLayout?.name} · {formatDuration(activeRoute.durationMinutes)} ·{' '}
                    <span className="font-mono font-medium text-[#0F5C4D] tabular-nums">
                      {formatCurrency(activeFare + returnFare)}/seat{' '}
                      {includeReturn ? 'round-trip' : 'one-way'}
                    </span>
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="org-name" className="block text-sm font-medium text-[#181B18]">
                  Organizer Name
                </label>
                <input
                  id="org-name"
                  type="text"
                  required
                  value={organizerName}
                  onChange={(e) => setOrganizerName(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] px-3 text-sm"
                />
              </div>

              <div>
                <label htmlFor="org-email" className="block text-sm font-medium text-[#181B18]">
                  Organizer Email
                </label>
                <input
                  id="org-email"
                  type="email"
                  required
                  value={organizerEmail}
                  onChange={(e) => setOrganizerEmail(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] px-3 text-sm"
                />
              </div>

              <div>
                <label htmlFor="org-phone" className="block text-sm font-medium text-[#181B18]">
                  Phone (Optional)
                </label>
                <input
                  id="org-phone"
                  type="tel"
                  value={organizerPhone}
                  onChange={(e) => setOrganizerPhone(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] px-3 text-sm"
                />
              </div>

              <div>
                <label htmlFor="org-stop" className="block text-sm font-medium text-[#181B18]">
                  Your Pickup Stop
                </label>
                <select
                  id="org-stop"
                  value={pickupStopId}
                  onChange={(e) => setPickupStopId(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                >
                  {activeRoute?.pickupStops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="hold-hours" className="block text-sm font-medium text-[#181B18]">
                  Seat-Hold Deadline
                </label>
                <select
                  id="hold-hours"
                  value={seatHoldHours}
                  onChange={(e) => setSeatHoldHours(Number(e.target.value))}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                >
                  <option value={24}>24 hours from now</option>
                  <option value={48}>48 hours from now</option>
                  <option value={72}>3 days from now</option>
                  <option value={168}>7 days from now</option>
                </select>
              </div>

              <div>
                <label htmlFor="pay-mode" className="block text-sm font-medium text-[#181B18]">
                  Payment Mode
                </label>
                <select
                  id="pay-mode"
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                >
                  <option value="individual">Everyone Pays Their Share</option>
                  <option value="organizer_pays_all">Organizer Pays All</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="trip-note" className="block text-sm font-medium text-[#181B18]">
                  Group Note (Optional)
                </label>
                <textarea
                  id="trip-note"
                  rows={2}
                  value={organizerNote}
                  onChange={(e) => setOrganizerNote(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E4E3DC] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-[#E4E3DC] pt-4">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] rounded-lg border border-[#E4E3DC] px-4 text-sm font-medium text-[#181B18]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] rounded-lg bg-[#0F5C4D] px-5 text-sm font-medium text-white hover:bg-[#0B463A]"
              >
                {submitting ? 'Creating Trip…' : 'Create Trip & Get Invite Link'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
