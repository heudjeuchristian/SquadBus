import { useMemo, useState } from 'react';
import {
  Check,
  Compass,
  DoorOpen,
  Luggage,
  RefreshCw,
  Search,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import type {
  AdjacentSeatResult,
  BusLayout,
  GroupTrip,
  Passenger,
  RebalanceResult,
  Route,
  Seat,
  TravelLeg,
} from '../../shared/types.ts';
import {
  evaluateSeatPreferenceIssues,
  formatDisplayDate,
  formatRsvpLabel,
  getPassengerSeatForLeg,
  isSeatHoldExpired,
} from '../../shared/pricing.ts';

interface SeatMapViewProps {
  trip: GroupTrip;
  route: Route;
  layout: BusLayout;
  role: 'organizer' | 'guest';
  onAssignSeat: (passengerId: string, seatId: string, leg: TravelLeg) => Promise<void>;
  onReleaseSeat: (passengerId: string, leg: TravelLeg) => Promise<void>;
  onFindAdjacent: (payload: {
    count: number;
    preferFront: boolean;
    leg: TravelLeg;
    holdForPassengerIds?: string[];
  }) => Promise<AdjacentSeatResult>;
  onSwapSeats: (passengerAId: string, passengerBId: string, leg: TravelLeg) => Promise<void>;
  onRebalance: (leg: TravelLeg, includePaid: boolean) => Promise<RebalanceResult>;
}

function buildSeatList(trip: GroupTrip, layout: BusLayout, leg: TravelLeg): Seat[] {
  const bySeat = new Map<string, Passenger>();
  for (const p of trip.passengers) {
    const sid = getPassengerSeatForLeg(p, leg);
    if (sid) bySeat.set(sid, p);
  }
  const unavailable = new Set(
    leg === 'return' ? trip.returnLeg?.unavailableSeatIds ?? [] : trip.unavailableSeatIds
  );
  const nowMs = Date.now();

  return layout.seats.map((def) => {
    if (unavailable.has(def.id)) {
      return {
        id: def.id,
        definition: def,
        status: 'unavailable',
        passengerId: null,
        passengerName: null,
        isExpiredHold: false,
        holdExpiresAt: null,
      };
    }
    const p = bySeat.get(def.id);
    if (p) {
      return {
        id: def.id,
        definition: def,
        status: p.rsvpStatus === 'confirmed' || p.rsvpStatus === 'paid' ? 'confirmed' : 'held',
        passengerId: p.id,
        passengerName: p.name,
        isExpiredHold: leg === 'outbound' ? isSeatHoldExpired(p, nowMs) : false,
        holdExpiresAt: leg === 'outbound' ? p.seatHoldExpiresAt : null,
      };
    }
    return {
      id: def.id,
      definition: def,
      status: 'available',
      passengerId: null,
      passengerName: null,
      isExpiredHold: false,
      holdExpiresAt: null,
    };
  });
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function SeatMapView({
  trip,
  route,
  layout,
  role,
  onAssignSeat,
  onReleaseSeat,
  onFindAdjacent,
  onSwapSeats,
  onRebalance,
}: SeatMapViewProps) {
  const hasReturn = Boolean(trip.returnLeg?.enabled);
  const [leg, setLeg] = useState<TravelLeg>('outbound');
  const activeLeg: TravelLeg = hasReturn ? leg : 'outbound';

  const seats = useMemo(() => buildSeatList(trip, layout, activeLeg), [trip, layout, activeLeg]);
  const seatByCoord = useMemo(() => {
    const map = new Map<string, Seat>();
    for (const s of seats) map.set(`${s.definition.row}-${s.definition.col}`, s);
    return map;
  }, [seats]);

  const prefIssues = useMemo(
    () => evaluateSeatPreferenceIssues(trip, layout, activeLeg),
    [trip, layout, activeLeg]
  );

  const [activePassengerId, setActivePassengerId] = useState<string>(() => {
    const unassigned = trip.passengers.find((p) => !p.seatId);
    return unassigned?.id ?? trip.passengers[0]?.id ?? '';
  });
  const [selectedSeatId, setSelectedSeatId] = useState<string | null>(null);
  const [swapTargetPassengerId, setSwapTargetPassengerId] = useState<string>('');
  const [adjacentCount, setAdjacentCount] = useState(3);
  const [preferFront, setPreferFront] = useState(true);
  const [adjacentPreview, setAdjacentPreview] = useState<AdjacentSeatResult | null>(null);
  const [selectedHoldMemberIds, setSelectedHoldMemberIds] = useState<string[]>([]);
  const [includePaidInRebalance, setIncludePaidInRebalance] = useState(false);
  const [busy, setBusy] = useState(false);

  const counts = useMemo(() => {
    let available = 0;
    let held = 0;
    let confirmed = 0;
    let unavailable = 0;
    for (const s of seats) {
      if (s.status === 'available') available++;
      else if (s.status === 'held') held++;
      else if (s.status === 'confirmed') confirmed++;
      else unavailable++;
    }
    return { available, held, confirmed, unavailable };
  }, [seats]);

  const activePassenger = trip.passengers.find((p) => p.id === activePassengerId) ?? trip.passengers[0];
  const inspectedSeat = selectedSeatId ? seats.find((s) => s.id === selectedSeatId) ?? null : null;
  const inspectedPassenger = inspectedSeat?.passengerId
    ? trip.passengers.find((p) => p.id === inspectedSeat.passengerId) ?? null
    : null;

  const highlightedSet = useMemo(
    () => new Set(adjacentPreview?.seatIds ?? []),
    [adjacentPreview]
  );

  const activeBusNumber =
    activeLeg === 'return' ? trip.returnLeg?.busNumber ?? trip.busNumber : trip.busNumber;
  const activeDate =
    activeLeg === 'return' ? trip.returnLeg?.departureDate ?? trip.departureDate : trip.departureDate;

  async function handleSeatClick(seat: Seat) {
    setSelectedSeatId(seat.id);
    if (seat.status === 'available' && activePassenger) {
      setAdjacentPreview(null);
      setBusy(true);
      try {
        await onAssignSeat(activePassenger.id, seat.id, activeLeg);
      } finally {
        setBusy(false);
      }
    }
  }

  async function handleFindAdjacentPreview() {
    setBusy(true);
    try {
      const result = await onFindAdjacent({
        count: adjacentCount,
        preferFront,
        leg: activeLeg,
      });
      setAdjacentPreview(result);
    } finally {
      setBusy(false);
    }
  }

  async function handleHoldAdjacentTogether() {
    if (!adjacentPreview) return;
    setBusy(true);
    try {
      const defaultTargets =
        selectedHoldMemberIds.length > 0
          ? selectedHoldMemberIds
          : trip.passengers
              .filter((p) => !getPassengerSeatForLeg(p, activeLeg))
              .slice(0, adjacentPreview.seatIds.length)
              .map((p) => p.id);

      const finalTargets =
        defaultTargets.length > 0
          ? defaultTargets
          : trip.passengers.slice(0, adjacentPreview.seatIds.length).map((p) => p.id);

      await onFindAdjacent({
        count: adjacentPreview.seatIds.length,
        preferFront,
        leg: activeLeg,
        holdForPassengerIds: finalTargets,
      });
      setAdjacentPreview(null);
      setSelectedHoldMemberIds([]);
    } finally {
      setBusy(false);
    }
  }

  function toggleHoldMember(pid: string) {
    setSelectedHoldMemberIds((prev) => {
      if (prev.includes(pid)) return prev.filter((id) => id !== pid);
      if (prev.length >= adjacentCount) return prev;
      return [...prev, pid];
    });
  }

  const frontLandmarks = layout.landmarks.filter((l) => l.rowStart === 0);
  const rearLandmarks = layout.landmarks.filter((l) => l.rowStart > layout.rows);
  const isBackBenchRow = (row: number) => layout.id === 'minibus-18' && row === 6;

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs text-[#585E59]">
            {route.title} · Bus {activeBusNumber} · {formatDisplayDate(activeDate)}
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-[#181B18]">
            Visual Seat Selector
          </h1>
          <p className="mt-1 text-sm text-[#585E59]">
            Click any open seat to hold it. Double-bookings are blocked atomically on the server.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          {hasReturn && (
            <div className="inline-flex rounded-xl bg-[#EFEFE9] p-1">
              <button
                type="button"
                onClick={() => {
                  setLeg('outbound');
                  setSelectedSeatId(null);
                  setAdjacentPreview(null);
                }}
                className={`min-h-[36px] rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeLeg === 'outbound' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
                }`}
              >
                Outbound Leg
              </button>
              <button
                type="button"
                onClick={() => {
                  setLeg('return');
                  setSelectedSeatId(null);
                  setAdjacentPreview(null);
                }}
                className={`min-h-[36px] rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  activeLeg === 'return' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
                }`}
              >
                Return Leg
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#585E59]">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded border border-[#CBD5D0] bg-white" />
              Open <strong className="font-mono text-[#181B18] tabular-nums">{counts.available}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded border border-[#D97706] bg-[#FEF3C7]" />
              Held <strong className="font-mono text-[#181B18] tabular-nums">{counts.held}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded border border-[#0F5C4D] bg-[#0F5C4D]" />
              Confirmed <strong className="font-mono text-[#181B18] tabular-nums">{counts.confirmed}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded border border-[#D6D6CE] bg-[#E5E5DE]" />
              Full <strong className="font-mono text-[#181B18] tabular-nums">{counts.unavailable}</strong>
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        {/* Left Control Column */}
        <div className="space-y-6 lg:col-span-5">
          {/* Active Passenger Assignment Picker */}
          <section className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
            <h2 className="font-display text-lg font-semibold text-[#181B18]">
              1. Pick Passenger ({activeLeg === 'return' ? 'Return' : 'Outbound'})
            </h2>
            <p className="mt-0.5 text-xs text-[#585E59]">
              Select a member below, then click any available seat on the bus chart.
            </p>

            <div className="mt-4 max-h-60 divide-y divide-[#E4E3DC] overflow-y-auto rounded-lg border border-[#E4E3DC]">
              {trip.passengers.map((p) => {
                const isActive = p.id === activePassenger?.id;
                const legSeat = getPassengerSeatForLeg(p, activeLeg);
                const expired = activeLeg === 'outbound' && isSeatHoldExpired(p);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setActivePassengerId(p.id);
                      if (legSeat) setSelectedSeatId(legSeat);
                    }}
                    className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm transition-colors ${
                      isActive ? 'bg-[#E7F2EE] text-[#0F5C4D]' : 'bg-white text-[#181B18] hover:bg-[#FAFAF7]'
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-medium">
                        {p.name}
                        {p.partyTag && (
                          <span className="ml-1.5 text-xs font-normal text-[#585E59]">
                            · {p.partyTag}
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-[#585E59]">
                        {formatRsvpLabel(p.rsvpStatus)}
                        {p.seatPreferences?.length > 0
                          ? ` · Prefers ${p.seatPreferences.map((k) => k.replace('_', ' ')).join(', ')}`
                          : ''}
                        {expired ? ' · Expired' : ''}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums whitespace-nowrap shrink-0">
                      {legSeat ? `Seat ${legSeat}` : 'Unassigned'}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Seat Preferences Check & Auto-Rebalance */}
          <section className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#181B18]">
                Seat Preferences Check
              </h2>
              <span className="font-mono text-xs text-[#585E59] tabular-nums">
                {prefIssues.length} conflict{prefIssues.length === 1 ? '' : 's'}
              </span>
            </div>

            {prefIssues.length === 0 ? (
              <p className="mt-2 text-xs text-[#15803D]">
                Every passenger&apos;s window, aisle, front-row, and sit-with preference is satisfied on this leg.
              </p>
            ) : (
              <ul className="mt-3 max-h-36 space-y-1.5 overflow-y-auto text-xs text-[#585E59]">
                {prefIssues.map((item, idx) => (
                  <li key={`${item.passengerId}-${idx}`}>
                    <strong className="text-[#181B18]">{item.passengerName}</strong>
                    {item.seatId ? ` (${item.seatId})` : ''}: {item.issue}
                  </li>
                ))}
              </ul>
            )}

            {role === 'organizer' && (
              <div className="mt-4 space-y-2.5 border-t border-[#E4E3DC] pt-4">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#585E59]">
                  <input
                    type="checkbox"
                    checked={includePaidInRebalance}
                    onChange={(e) => setIncludePaidInRebalance(e.target.checked)}
                    className="accent-[#0F5C4D]"
                  />
                  Allow moving already-paid seats too
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onRebalance(activeLeg, includePaidInRebalance);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#0F5C4D]/35 bg-[#E7F2EE] px-4 text-xs font-semibold text-[#0F5C4D] hover:bg-[#dcebe6] disabled:opacity-60"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Auto-Rebalance {activeLeg === 'return' ? 'Return' : 'Outbound'} Seats
                </button>
              </div>
            )}
          </section>

          {/* One-Click "Find N Adjacent Seats" Engine */}
          <section className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#0F5C4D]" />
              <h2 className="font-display text-lg font-semibold text-[#181B18]">
                Find N Adjacent Seats
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#585E59]">
              Finds the tightest cluster in the same row, across the aisle, or in neighboring rows.
            </p>

            <div className="mt-4 flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-xs font-medium text-[#181B18]">Seats needed</label>
                <div className="mt-1 inline-flex rounded-lg border border-[#E4E3DC] bg-[#FAFAF7] p-0.5">
                  {[2, 3, 4, 5, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setAdjacentCount(n);
                        setSelectedHoldMemberIds((prev) => prev.slice(0, n));
                        setAdjacentPreview(null);
                      }}
                      className={`h-9 w-9 rounded-md font-mono text-sm font-medium transition-colors ${
                        adjacentCount === n
                          ? 'bg-[#0F5C4D] text-white'
                          : 'text-[#585E59] hover:text-[#181B18]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-xs text-[#181B18]">
                <input
                  type="checkbox"
                  checked={preferFront}
                  onChange={(e) => setPreferFront(e.target.checked)}
                  className="accent-[#0F5C4D]"
                />
                Prefer front rows
              </label>
            </div>

            <button
              type="button"
              onClick={handleFindAdjacentPreview}
              disabled={busy}
              className="mt-4 inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-[#0F5C4D] px-4 text-sm font-medium text-white hover:bg-[#0B463A] disabled:opacity-60"
            >
              <Search className="h-4 w-4" />
              {busy ? 'Searching Coach…' : `Find ${adjacentCount} Adjacent Seats`}
            </button>

            {adjacentPreview && (
              <div className="mt-4 space-y-3 rounded-xl border border-[#0F5C4D]/30 bg-[#E7F2EE]/60 p-4">
                <p className="text-sm font-medium text-[#0F5C4D]">{adjacentPreview.explanation}</p>
                <div className="flex flex-wrap gap-1.5">
                  {trip.passengers.map((p) => {
                    const checked = selectedHoldMemberIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => toggleHoldMember(p.id)}
                        className={`min-h-[30px] rounded-md border px-2.5 text-xs transition-colors ${
                          checked
                            ? 'border-[#0F5C4D] bg-[#0F5C4D] text-white'
                            : 'border-[#CBD5D0] bg-white text-[#181B18]'
                        }`}
                      >
                        {p.name.split(' ')[0]}
                      </button>
                    );
                  })}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleHoldAdjacentTogether}
                    disabled={busy}
                    className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#0F5C4D] px-3 text-xs font-medium text-white"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Hold {adjacentPreview.seatIds.join(', ')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjacentPreview(null)}
                    className="min-h-[38px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Selected Seat Inspector */}
          {inspectedSeat && (
            <section className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs text-[#585E59]">
                    Selected ({activeLeg === 'return' ? 'Return' : 'Outbound'})
                  </p>
                  <h3 className="font-display text-2xl font-semibold text-[#181B18]">
                    Seat <span className="font-mono">{inspectedSeat.id}</span>
                  </h3>
                  <p className="mt-0.5 text-xs text-[#585E59] capitalize">
                    Row {inspectedSeat.definition.row} · {inspectedSeat.definition.position} ·{' '}
                    {inspectedSeat.status}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSeatId(null)}
                  className="rounded p-1 text-[#585E59] hover:bg-[#EFEFE9]"
                  aria-label="Close seat details"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {inspectedPassenger ? (
                <div className="mt-4 space-y-3 border-t border-[#E4E3DC] pt-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-[#181B18]">{inspectedPassenger.name}</span>
                    <span className="text-xs text-[#585E59]">
                      {formatRsvpLabel(inspectedPassenger.rsvpStatus)}
                    </span>
                  </div>
                  {role === 'organizer' && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex gap-2">
                        <select
                          value={swapTargetPassengerId}
                          onChange={(e) => setSwapTargetPassengerId(e.target.value)}
                          aria-label="Swap with passenger"
                          className="min-h-[38px] flex-1 rounded-lg border border-[#E4E3DC] bg-white px-2.5 text-xs"
                        >
                          <option value="">Swap seat with…</option>
                          {trip.passengers
                            .filter((p) => p.id !== inspectedPassenger.id)
                            .map((p) => {
                              const s = getPassengerSeatForLeg(p, activeLeg);
                              return (
                                <option key={p.id} value={p.id}>
                                  {p.name} ({s ? `Seat ${s}` : 'Unassigned'})
                                </option>
                              );
                            })}
                        </select>
                        <button
                          type="button"
                          disabled={!swapTargetPassengerId || busy}
                          onClick={async () => {
                            await onSwapSeats(inspectedPassenger.id, swapTargetPassengerId, activeLeg);
                            setSwapTargetPassengerId('');
                          }}
                          className="min-h-[38px] rounded-lg border border-[#E4E3DC] px-3 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9] disabled:opacity-45"
                        >
                          Swap
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onReleaseSeat(inspectedPassenger.id, activeLeg)}
                        className="min-h-[38px] w-full rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 text-xs font-medium text-[#991B1B]"
                      >
                        Release Seat {inspectedSeat.id}
                      </button>
                    </div>
                  )}
                </div>
              ) : inspectedSeat.status === 'unavailable' ? (
                <p className="mt-4 border-t border-[#E4E3DC] pt-3 text-xs text-[#585E59]">
                  Reserved by another traveler on Bus {activeBusNumber}.
                </p>
              ) : (
                <p className="mt-4 border-t border-[#E4E3DC] pt-3 text-xs text-[#0F5C4D]">
                  Open seat — click while {activePassenger?.name ?? 'a passenger'} is selected to assign it.
                </p>
              )}
            </section>
          )}
        </div>

        {/* Right Interactive Bus Coach Map */}
        <div className="lg:col-span-7">
          <div className="mx-auto max-w-[560px] rounded-[2rem] border border-[#D4D3CA] bg-white p-5 sm:p-7">
            <div className="mb-4 text-center">
              <div className="mx-auto h-2 w-2/3 rounded-full bg-[#E4E3DC]" />
              <p className="mt-2 text-xs font-medium tracking-wide text-[#585E59]">
                Front of Coach · {activeLeg === 'return' ? 'Return Leg' : 'Outbound Leg'} · Bus{' '}
                {activeBusNumber}
              </p>
            </div>

            <div
              className="mb-5 grid gap-2"
              style={{ gridTemplateColumns: `repeat(${layout.gridCols}, minmax(0, 1fr))` }}
            >
              {frontLandmarks.map((lm) => (
                <div
                  key={lm.id}
                  style={{ gridColumn: `${lm.colStart + 1} / span ${lm.colSpan ?? 1}` }}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#D4D3CA] bg-[#FAFAF7] px-2 py-2.5 text-xs font-medium text-[#585E59]"
                >
                  {lm.type === 'driver' ? (
                    <Compass className="h-3.5 w-3.5" />
                  ) : (
                    <DoorOpen className="h-3.5 w-3.5" />
                  )}
                  <span className="truncate">{lm.label}</span>
                </div>
              ))}
            </div>

            <div className="space-y-2.5">
              {Array.from({ length: layout.rows }, (_, idx) => idx + 1).map((row) => {
                const backBench = isBackBenchRow(row);
                const gridCols = backBench ? 3 : layout.gridCols;

                return (
                  <div key={row} className="flex items-center gap-2">
                    <span className="w-5 shrink-0 text-right font-mono text-[11px] text-[#585E59] tabular-nums">
                      {row}
                    </span>
                    <div
                      className="grid flex-1 gap-2"
                      style={{
                        gridTemplateColumns: backBench
                          ? 'repeat(3, minmax(0, 1fr))'
                          : layout.id === 'minibus-18'
                            ? 'minmax(0,1fr) 36px minmax(0,1fr) minmax(0,1fr)'
                            : 'minmax(0,1fr) minmax(0,1fr) 36px minmax(0,1fr) minmax(0,1fr)',
                      }}
                    >
                      {Array.from({ length: gridCols }, (_, col) => {
                        if (!backBench && col === layout.aisleCol) {
                          return (
                            <div
                              key={`aisle-${row}-${col}`}
                              className="flex items-center justify-center text-[10px] tracking-widest text-[#A2A6A0]"
                              aria-hidden="true"
                            >
                              {row === 1 ? 'AISLE' : '·'}
                            </div>
                          );
                        }

                        const seat = seatByCoord.get(`${row}-${col}`);
                        if (!seat) return <div key={`empty-${row}-${col}`} />;

                        const isSelected = seat.id === selectedSeatId;
                        const isHighlighted = highlightedSet.has(seat.id);

                        let seatClasses =
                          'border-[#CBD5D0] bg-white text-[#181B18] hover:border-[#0F5C4D] hover:bg-[#F3F8F6]';
                        if (isHighlighted) {
                          seatClasses =
                            'border-[#0F5C4D] bg-[#E7F2EE] text-[#0F5C4D] ring-2 ring-[#0F5C4D]/40';
                        } else if (seat.status === 'confirmed') {
                          seatClasses = 'border-[#0F5C4D] bg-[#0F5C4D] text-white hover:bg-[#0B463A]';
                        } else if (seat.status === 'held') {
                          seatClasses = seat.isExpiredHold
                            ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B] border-dashed'
                            : 'border-[#D97706] bg-[#FEF3C7] text-[#92400E] hover:bg-[#FDE68A]';
                        } else if (seat.status === 'unavailable') {
                          seatClasses =
                            'border-[#DFDFD8] bg-[#ECECE6] text-[#949894] cursor-not-allowed';
                        }

                        return (
                          <button
                            key={seat.id}
                            type="button"
                            disabled={busy && seat.status === 'available'}
                            onClick={() => handleSeatClick(seat)}
                            title={
                              seat.passengerName
                                ? `Seat ${seat.id} — ${seat.passengerName} (${seat.status})`
                                : seat.status === 'unavailable'
                                  ? `Seat ${seat.id} — Unavailable`
                                  : `Seat ${seat.id} — Available (${seat.definition.position})`
                            }
                            aria-label={`Seat ${seat.id} ${seat.status}`}
                            className={`relative flex h-12 flex-col items-center justify-center rounded-xl border text-center transition-colors ${seatClasses} ${
                              isSelected ? 'ring-2 ring-[#181B18] ring-offset-1' : ''
                            }`}
                          >
                            <span className="font-mono text-xs font-semibold leading-none tabular-nums">
                              {seat.id}
                            </span>
                            <span className="mt-0.5 text-[10px] leading-none opacity-85">
                              {seat.passengerName
                                ? initials(seat.passengerName)
                                : seat.status === 'unavailable'
                                  ? 'Full'
                                  : isHighlighted
                                    ? 'Match'
                                    : seat.definition.position === 'window'
                                      ? 'Win'
                                      : 'Aisle'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              className="mt-6 grid gap-2"
              style={{ gridTemplateColumns: `repeat(${layout.gridCols}, minmax(0, 1fr))` }}
            >
              {rearLandmarks.map((lm) => (
                <div
                  key={lm.id}
                  style={{ gridColumn: `${lm.colStart + 1} / span ${lm.colSpan ?? 1}` }}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#D4D3CA] bg-[#FAFAF7] px-2 py-3 text-xs font-medium text-[#585E59]"
                >
                  {lm.type === 'luggage' ? (
                    <Luggage className="h-3.5 w-3.5" />
                  ) : lm.type === 'wc' ? (
                    <UserCheck className="h-3.5 w-3.5" />
                  ) : null}
                  <span className="truncate">{lm.label}</span>
                </div>
              ))}
            </div>

            <div className="mt-5 border-t border-[#E4E3DC] pt-4 text-center text-xs text-[#585E59]">
              {layout.amenities.join(' · ')}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
