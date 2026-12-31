import { useMemo, useState } from 'react';
import { CheckCircle2, Circle, Printer, X } from 'lucide-react';
import type { BusLayout, GroupTrip, Passenger, Route, TravelLeg } from '../../shared/types.ts';
import {
  formatDisplayDate,
  formatPickupArrival,
  getArrivalTime,
  getPassengerSeatForLeg,
} from '../../shared/pricing.ts';
import { QrCodeSvg } from './QrCodeSvg.tsx';

interface BoardingPassModalProps {
  open: boolean;
  trip: GroupTrip;
  route: Route;
  layout: BusLayout;
  onClose: () => void;
  onToggleCheckIn: (passengerId: string, checkedIn: boolean, leg: TravelLeg) => Promise<void>;
}

export function BoardingPassModal({
  open,
  trip,
  route,
  layout,
  onClose,
  onToggleCheckIn,
}: BoardingPassModalProps) {
  const hasReturn = Boolean(trip.returnLeg?.enabled);
  const [leg, setLeg] = useState<TravelLeg>('outbound');
  const [mode, setMode] = useState<'group' | 'individual'>('group');
  const [selectedPassengerId, setSelectedPassengerId] = useState<string>(
    trip.passengers[0]?.id ?? ''
  );

  const activeLeg: TravelLeg = hasReturn ? leg : 'outbound';
  const activeBus =
    activeLeg === 'return' ? trip.returnLeg?.busNumber ?? trip.busNumber : trip.busNumber;
  const activeDate =
    activeLeg === 'return' ? trip.returnLeg?.departureDate ?? trip.departureDate : trip.departureDate;
  const activeDepId =
    activeLeg === 'return' ? trip.returnLeg?.departureId ?? trip.departureId : trip.departureId;

  const selectedPassenger: Passenger | undefined =
    trip.passengers.find((p) => p.id === selectedPassengerId) ?? trip.passengers[0];

  const stopHeadcounts = useMemo(() => {
    return route.pickupStops.map((stop) => {
      const members = trip.passengers.filter((p) => p.pickupStopId === stop.id);
      const { timeLabel } = formatPickupArrival(route, activeDepId, stop.id);
      return {
        stop,
        timeLabel,
        count: members.length,
        checkedInCount: members.filter((m) =>
          activeLeg === 'return' ? m.returnCheckedIn : m.boardingCheckedIn
        ).length,
        seats: members
          .map((m) => getPassengerSeatForLeg(m, activeLeg))
          .filter(Boolean) as string[],
      };
    });
  }, [route, trip, activeDepId, activeLeg]);

  if (!open) return null;

  const assignedSeats = trip.passengers
    .map((p) => getPassengerSeatForLeg(p, activeLeg))
    .filter(Boolean)
    .sort() as string[];
  const checkedInTotal = trip.passengers.filter((p) =>
    activeLeg === 'return' ? p.returnCheckedIn : p.boardingCheckedIn
  ).length;
  const arrivalTime = getArrivalTime(route, activeDepId);
  const firstDep = route.departures.find((d) => d.id === activeDepId) ?? route.departures[0];

  const groupQrPayload = JSON.stringify({
    pass: 'GROUP',
    leg: activeLeg.toUpperCase(),
    code: trip.inviteCode,
    bus: activeBus,
    route: route.id,
    date: activeDate,
    pax: trip.passengers.length,
    seats: assignedSeats,
  });

  const individualPickup = selectedPassenger
    ? formatPickupArrival(route, activeDepId, selectedPassenger.pickupStopId)
    : null;
  const individualSeat = selectedPassenger
    ? getPassengerSeatForLeg(selectedPassenger, activeLeg)
    : null;

  const individualQrPayload = selectedPassenger
    ? JSON.stringify({
        pass: 'MEMBER',
        leg: activeLeg.toUpperCase(),
        code: trip.inviteCode,
        bus: activeBus,
        id: selectedPassenger.id,
        name: selectedPassenger.name,
        seat: individualSeat ?? 'UNASSIGNED',
      })
    : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#181B18]/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="boarding-pass-title"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#E4E3DC] bg-[#F6F6F2]">
        <div className="flex items-center justify-between border-b border-[#E4E3DC] bg-white px-6 py-4">
          <div>
            <h2 id="boarding-pass-title" className="font-display text-xl font-semibold text-[#181B18]">
              Digital Boarding Pass &amp; Check-In
            </h2>
            <p className="text-xs text-[#585E59]">
              {trip.name} · Bus {activeBus} · {formatDisplayDate(activeDate)}
            </p>
          </div>
          <div className="no-print flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E4E3DC] px-2.5 text-xs text-[#181B18] hover:bg-[#EFEFE9]"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-[#585E59] hover:bg-[#EFEFE9]"
              aria-label="Close boarding pass"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="space-y-6 p-6">
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg bg-[#E9E8E1] p-1">
              <button
                type="button"
                onClick={() => setMode('group')}
                className={`min-h-[34px] rounded-md px-3.5 text-xs font-medium ${
                  mode === 'group' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
                }`}
              >
                Group Master Pass
              </button>
              <button
                type="button"
                onClick={() => setMode('individual')}
                className={`min-h-[34px] rounded-md px-3.5 text-xs font-medium ${
                  mode === 'individual' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
                }`}
              >
                Individual Passes
              </button>
            </div>

            {hasReturn && (
              <div className="inline-flex rounded-lg bg-[#E9E8E1] p-1">
                <button
                  type="button"
                  onClick={() => setLeg('outbound')}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-medium ${
                    activeLeg === 'outbound' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
                  }`}
                >
                  Outbound
                </button>
                <button
                  type="button"
                  onClick={() => setLeg('return')}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-medium ${
                    activeLeg === 'return' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
                  }`}
                >
                  Return
                </button>
              </div>
            )}
          </div>

          {mode === 'group' ? (
            <div className="overflow-hidden rounded-2xl border border-[#E4E3DC] bg-white">
              <div className="grid grid-cols-1 gap-6 p-6 sm:grid-cols-12">
                <div className="flex flex-col justify-between space-y-5 sm:col-span-7">
                  <div>
                    <p className="text-xs font-medium text-[#0F5C4D]">
                      SquadBus Group Ticket · {activeLeg === 'return' ? 'Return Leg' : 'Outbound Leg'}
                    </p>
                    <h3 className="mt-1 font-display text-2xl font-semibold text-[#181B18]">
                      {activeLeg === 'return'
                        ? `${route.destination} → ${route.origin}`
                        : `${route.origin} → ${route.destination}`}
                    </h3>
                    <p className="mt-1 text-xs text-[#585E59]">
                      {layout.name} · Departs {firstDep?.label.split(' ').slice(0, 2).join(' ')} · Arrives {arrivalTime}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-4 border-t border-[#E4E3DC] pt-4 text-sm">
                    <div>
                      <p className="text-xs text-[#585E59]">Bus Number</p>
                      <p className="font-mono font-semibold text-[#181B18]">{activeBus}</p>
                    </div>
                    <div>
                      <p className="text-xs text-[#585E59]">Group Code</p>
                      <p className="font-mono font-semibold text-[#0F5C4D]">{trip.inviteCode}</p>
                    </div>
                    <div>
                      <p className="text-xs text-[#585E59]">Checked In</p>
                      <p className="font-mono font-semibold text-[#181B18] tabular-nums">
                        {checkedInTotal} / {trip.passengers.length}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-[#585E59]">Seats</p>
                      <p className="font-mono text-xs font-semibold text-[#181B18] leading-relaxed">
                        {assignedSeats.length > 0 ? assignedSeats.join(', ') : 'None yet'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center border-t border-dashed border-[#D4D3CA] pt-5 sm:col-span-5 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
                  <QrCodeSvg value={groupQrPayload} size={160} />
                  <p className="mt-2 font-mono text-[11px] text-[#585E59]">
                    {activeLeg.toUpperCase()} · {trip.inviteCode}
                  </p>
                </div>
              </div>

              <div className="border-t border-[#E4E3DC] bg-[#FAFAF7] px-6 py-4">
                <p className="text-xs font-medium text-[#181B18]">Headcount by Pickup Stop</p>
                <div className="mt-3 divide-y divide-[#E4E3DC]">
                  {stopHeadcounts.map(({ stop, timeLabel, count, checkedInCount, seats }) => (
                    <div key={stop.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                      <div>
                        <span className="font-medium text-[#181B18]">{stop.name}</span>
                        <span className="mx-1.5 text-[#585E59]">·</span>
                        <span className="font-mono text-[#0F5C4D] tabular-nums">{timeLabel}</span>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className="font-semibold text-[#181B18]">
                          {count} rider{count === 1 ? '' : 's'} ({checkedInCount} boarded)
                        </p>
                        <p className="text-[11px] text-[#585E59]">
                          {seats.length > 0 ? seats.join(', ') : 'Unassigned'}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <select
                value={selectedPassenger?.id ?? ''}
                onChange={(e) => setSelectedPassengerId(e.target.value)}
                aria-label="Select passenger pass"
                className="no-print min-h-[42px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
              >
                {trip.passengers.map((p) => {
                  const s = getPassengerSeatForLeg(p, activeLeg);
                  return (
                    <option key={p.id} value={p.id}>
                      {p.name} ({s ? `Seat ${s}` : 'Unassigned'})
                    </option>
                  );
                })}
              </select>

              {selectedPassenger && (
                <div className="grid grid-cols-1 gap-6 rounded-2xl border border-[#E4E3DC] bg-white p-6 sm:grid-cols-12">
                  <div className="space-y-4 sm:col-span-7">
                    <div>
                      <p className="text-xs font-medium text-[#0F5C4D]">
                        Individual Pass · {activeLeg === 'return' ? 'Return' : 'Outbound'}
                      </p>
                      <h3 className="mt-1 font-display text-2xl font-semibold text-[#181B18]">
                        {selectedPassenger.name}
                      </h3>
                    </div>
                    <div className="grid grid-cols-2 gap-4 border-t border-[#E4E3DC] pt-4 text-sm">
                      <div>
                        <p className="text-xs text-[#585E59]">Seat</p>
                        <p className="font-mono text-xl font-semibold text-[#181B18]">
                          {individualSeat ?? 'TBD'}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-[#585E59]">Bus</p>
                        <p className="font-mono text-xl font-semibold text-[#181B18]">{activeBus}</p>
                      </div>
                      <div>
                        <p className="text-xs text-[#585E59]">Stop</p>
                        <p className="font-medium text-[#181B18]">{individualPickup?.stop?.name}</p>
                      </div>
                      <div>
                        <p className="text-xs text-[#585E59]">Time</p>
                        <p className="font-mono font-semibold text-[#0F5C4D] tabular-nums">
                          {individualPickup?.timeLabel}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-col items-center justify-center border-t border-dashed border-[#D4D3CA] pt-5 sm:col-span-5 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
                    <QrCodeSvg value={individualQrPayload} size={156} />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Curbside Check-In List */}
          <div className="rounded-2xl border border-[#E4E3DC] bg-white">
            <div className="flex items-center justify-between border-b border-[#E4E3DC] px-6 py-3.5">
              <h3 className="font-display text-base font-semibold text-[#181B18]">
                {activeLeg === 'return' ? 'Return Boarding Check-In' : 'Outbound Boarding Check-In'}
              </h3>
              <span className="font-mono text-xs text-[#585E59] tabular-nums">
                {checkedInTotal} of {trip.passengers.length} boarded
              </span>
            </div>
            <div className="divide-y divide-[#E4E3DC]">
              {trip.passengers.map((p) => {
                const checked = activeLeg === 'return' ? p.returnCheckedIn : p.boardingCheckedIn;
                const s = getPassengerSeatForLeg(p, activeLeg);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void onToggleCheckIn(p.id, !checked, activeLeg)}
                    className="flex w-full items-center justify-between px-6 py-3 text-left text-sm hover:bg-[#FAFAF7]"
                  >
                    <div className="flex items-center gap-3">
                      {checked ? (
                        <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
                      ) : (
                        <Circle className="h-4 w-4 text-[#B5B8B4]" />
                      )}
                      <span className={`font-medium ${checked ? 'text-[#15803D]' : 'text-[#181B18]'}`}>
                        {p.name}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-[#585E59] tabular-nums">
                      {s ? `Seat ${s}` : 'Unassigned'} · {checked ? 'Boarded' : 'Check in'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
