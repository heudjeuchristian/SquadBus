import { useState } from 'react';
import { Copy, ExternalLink, MapPin, Printer, Send } from 'lucide-react';
import type { GroupTrip, Route, TripDayPhase } from '../../shared/types.ts';
import {
  formatPickupArrival,
  formatRelativeTimeAgo,
  getArrivalTime,
} from '../../shared/pricing.ts';

interface TripDayPanelProps {
  trip: GroupTrip;
  route: Route;
  role: 'organizer' | 'guest';
  onUpdateStatus: (payload: {
    phase?: TripDayPhase;
    currentStopId?: string | null;
    delayMinutes?: number;
    driverName?: string;
    driverPhone?: string;
    coachPlate?: string;
  }) => Promise<void>;
  onPostAlert: (payload: { message: string; stopId?: string | null; author?: string }) => Promise<void>;
  onCopyAddress: (address: string) => void;
  onPrint: () => void;
}

const PHASES: Array<{ id: TripDayPhase; label: string }> = [
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'boarding', label: 'Boarding' },
  { id: 'en_route', label: 'En Route' },
  { id: 'arrived', label: 'Arrived' },
];

const DELAY_OPTIONS = [0, 5, 10, 15, 30];

export function TripDayPanel({
  trip,
  route,
  role,
  onUpdateStatus,
  onPostAlert,
  onCopyAddress,
  onPrint,
}: TripDayPanelProps) {
  const status = trip.tripDayStatus;
  const [alertText, setAlertText] = useState('');
  const [alertStopId, setAlertStopId] = useState(route.pickupStops[0]?.id ?? '');
  const [editingDriver, setEditingDriver] = useState(false);
  const [driverName, setDriverName] = useState(status.driverName);
  const [driverPhone, setDriverPhone] = useState(status.driverPhone);
  const [coachPlate, setCoachPlate] = useState(status.coachPlate);

  const etaTime = getArrivalTime(route, trip.departureId, status.delayMinutes);
  const scheduledArrival = getArrivalTime(route, trip.departureId, 0);

  async function submitAlert(e: React.FormEvent) {
    e.preventDefault();
    if (!alertText.trim()) return;
    await onPostAlert({
      message: alertText.trim(),
      stopId: alertStopId || null,
      author: trip.passengers.find((p) => p.isOrganizer)?.name ?? 'Organizer',
    });
    setAlertText('');
  }

  return (
    <section className="space-y-6">
      {/* Status Overview */}
      <div className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="text-xs text-[#585E59]">
              Bus <span className="font-mono">{trip.busNumber}</span> · Updated{' '}
              {formatRelativeTimeAgo(status.lastUpdatedAt)}
            </p>
            <h2 className="mt-1 font-display text-2xl font-semibold text-[#181B18]">
              Trip Day Live Status
            </h2>
            <p className="mt-1 text-sm text-[#585E59]">
              {status.delayMinutes > 0 ? (
                <span className="font-medium text-[#B45309]">
                  Running {status.delayMinutes} min late · Updated arrival {etaTime} (was {scheduledArrival})
                </span>
              ) : (
                <span className="font-medium text-[#15803D]">
                  On schedule · Estimated arrival {etaTime}
                </span>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onPrint}
            className="no-print inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3.5 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9] whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Driver Sheet
          </button>
        </div>

        {/* Driver & Coach Details */}
        <div className="mt-5 grid grid-cols-1 gap-4 border-t border-[#E4E3DC] pt-5 sm:grid-cols-3">
          <div>
            <p className="text-xs text-[#585E59]">Driver</p>
            <p className="mt-0.5 text-sm font-medium text-[#181B18]">{status.driverName}</p>
          </div>
          <div>
            <p className="text-xs text-[#585E59]">Dispatch / Driver Phone</p>
            <p className="mt-0.5 font-mono text-sm text-[#181B18]">{status.driverPhone}</p>
          </div>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs text-[#585E59]">Coach Plate</p>
              <p className="mt-0.5 font-mono text-sm font-semibold text-[#181B18]">{status.coachPlate}</p>
            </div>
            {role === 'organizer' && !editingDriver && (
              <button
                type="button"
                onClick={() => {
                  setDriverName(status.driverName);
                  setDriverPhone(status.driverPhone);
                  setCoachPlate(status.coachPlate);
                  setEditingDriver(true);
                }}
                className="no-print text-xs font-medium text-[#0F5C4D] hover:underline"
              >
                Edit
              </button>
            )}
          </div>
        </div>

        {editingDriver && (
          <div className="no-print mt-4 grid grid-cols-1 gap-3 rounded-xl bg-[#FAFAF7] p-4 sm:grid-cols-4">
            <input
              type="text"
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="Driver name"
              className="min-h-[38px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs"
            />
            <input
              type="text"
              value={driverPhone}
              onChange={(e) => setDriverPhone(e.target.value)}
              placeholder="Driver phone"
              className="min-h-[38px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs"
            />
            <input
              type="text"
              value={coachPlate}
              onChange={(e) => setCoachPlate(e.target.value)}
              placeholder="Coach plate"
              className="min-h-[38px] rounded-lg border border-[#E4E3DC] bg-white px-3 font-mono text-xs"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  await onUpdateStatus({ driverName, driverPhone, coachPlate });
                  setEditingDriver(false);
                }}
                className="min-h-[38px] flex-1 rounded-lg bg-[#0F5C4D] text-xs font-medium text-white"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditingDriver(false)}
                className="min-h-[38px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Organizer Live Phase & Delay Controls */}
        {role === 'organizer' && (
          <div className="no-print mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#E4E3DC] pt-5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#EFEFE9] p-1">
              {PHASES.map((ph) => (
                <button
                  key={ph.id}
                  type="button"
                  onClick={() => void onUpdateStatus({ phase: ph.id })}
                  className={`min-h-[34px] rounded-md px-3 text-xs font-medium transition-colors ${
                    status.phase === ph.id
                      ? 'bg-[#0F5C4D] text-white'
                      : 'text-[#585E59] hover:text-[#181B18]'
                  }`}
                >
                  {ph.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-[#585E59]">
              <span>Delay:</span>
              <div className="inline-flex rounded-lg bg-[#EFEFE9] p-0.5">
                {DELAY_OPTIONS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => void onUpdateStatus({ delayMinutes: mins })}
                    className={`min-h-[32px] rounded-md px-2.5 font-mono text-xs font-medium transition-colors ${
                      status.delayMinutes === mins
                        ? mins === 0
                          ? 'bg-white text-[#15803D] shadow-xs'
                          : 'bg-[#FEF3C7] text-[#92400E]'
                        : 'text-[#585E59] hover:text-[#181B18]'
                    }`}
                  >
                    {mins === 0 ? 'On Time' : `+${mins}m`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Pickup Stop Timeline with Map Links */}
      <div className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
        <h3 className="font-display text-lg font-semibold text-[#181B18]">
          Pickup Stops &amp; Meeting Points
        </h3>
        <div className="mt-4 divide-y divide-[#E4E3DC]">
          {route.pickupStops.map((stop, idx) => {
            const sched = formatPickupArrival(route, trip.departureId, stop.id, 0);
            const live = formatPickupArrival(route, trip.departureId, stop.id, status.delayMinutes);
            const riders = trip.passengers.filter((p) => p.pickupStopId === stop.id);
            const checkedIn = riders.filter((r) => r.boardingCheckedIn).length;
            const isCurrent = status.currentStopId === stop.id;
            const mapHref = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(stop.address)}`;

            return (
              <div key={stop.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#E4E3DC] bg-[#FAFAF7] font-mono text-xs font-semibold text-[#0F5C4D]">
                    {idx + 1}
                  </div>
                  <div>
                    <p className="font-medium text-[#181B18]">
                      {stop.name}
                      {isCurrent && (
                        <span className="ml-2 text-xs font-medium text-[#0F5C4D]">· Active stop</span>
                      )}
                    </p>
                    <p className="text-xs text-[#585E59]">{stop.address}</p>
                    {stop.notes && <p className="mt-0.5 text-xs text-[#585E59]">{stop.notes}</p>}
                    <div className="no-print mt-2 flex flex-wrap items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => onCopyAddress(stop.address)}
                        className="inline-flex items-center gap-1 text-[#0F5C4D] hover:underline"
                      >
                        <Copy className="h-3 w-3" />
                        Copy Address
                      </button>
                      <a
                        href={mapHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[#0F5C4D] hover:underline"
                      >
                        <MapPin className="h-3 w-3" />
                        Open Map Pin
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      {role === 'organizer' && !isCurrent && (
                        <button
                          type="button"
                          onClick={() => void onUpdateStatus({ currentStopId: stop.id })}
                          className="text-[#585E59] hover:text-[#181B18] hover:underline"
                        >
                          Set Active Stop
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pl-10 text-left sm:pl-0 sm:text-right">
                  <p className="font-mono text-sm font-semibold tabular-nums text-[#181B18]">
                    {live.timeLabel}
                    {status.delayMinutes > 0 && (
                      <span className="ml-1.5 text-xs font-normal text-[#585E59] line-through">
                        {sched.timeLabel}
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-[#585E59] tabular-nums">
                    {riders.length} rider{riders.length === 1 ? '' : 's'} ({checkedIn} checked in)
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Live Updates & Quick Delay Alerts */}
      <div className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
        <h3 className="font-display text-lg font-semibold text-[#181B18]">
          Updates &amp; Curbside Alerts
        </h3>

        {role === 'organizer' && (
          <form onSubmit={submitAlert} className="no-print mt-4 space-y-3 border-b border-[#E4E3DC] pb-5">
            <div className="flex flex-col gap-2 sm:flex-row">
              <select
                value={alertStopId}
                onChange={(e) => setAlertStopId(e.target.value)}
                aria-label="Pickup stop"
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs sm:w-48"
              >
                {route.pickupStops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={alertText}
                onChange={(e) => setAlertText(e.target.value)}
                placeholder="Post update (e.g. Coach parked right past the crosswalk)"
                className="min-h-[40px] flex-1 rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <button
                type="submit"
                disabled={!alertText.trim()}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white hover:bg-[#0B463A] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                Post
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                'Running 5 min late at pickup',
                'Coach has arrived — boarding now',
                'Please label ski & luggage bags before loading',
              ].map((quick) => (
                <button
                  key={quick}
                  type="button"
                  onClick={() => void onPostAlert({ message: quick, stopId: alertStopId || null })}
                  className="rounded-md bg-[#EFEFE9] px-2.5 py-1 text-xs text-[#181B18] hover:bg-[#E4E3DC]"
                >
                  + {quick}
                </button>
              ))}
            </div>
          </form>
        )}

        {status.alerts.length === 0 ? (
          <p className="mt-4 text-sm text-[#585E59]">No updates posted yet.</p>
        ) : (
          <div className="mt-4 divide-y divide-[#E4E3DC]">
            {status.alerts.map((al) => {
              const stop = al.stopId ? route.pickupStops.find((s) => s.id === al.stopId) : null;
              return (
                <div key={al.id} className="py-3">
                  <p className="text-sm text-[#181B18]">{al.message}</p>
                  <p className="mt-0.5 text-xs text-[#585E59]">
                    {al.author}
                    {stop ? ` · ${stop.name}` : ''} · {formatRelativeTimeAgo(al.createdAt)}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
