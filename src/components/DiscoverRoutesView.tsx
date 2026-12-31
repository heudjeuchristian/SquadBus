import { useMemo, useState } from 'react';
import { ArrowRight, Calendar, Search, Users } from 'lucide-react';
import type { BusLayout, GroupTrip, Route } from '../../shared/types.ts';
import {
  computeTripLedgerSummary,
  formatCurrency,
  formatDisplayDate,
  formatDuration,
  getRouteBaseFare,
} from '../../shared/pricing.ts';
import { RouteArtwork } from './RouteArtwork.tsx';

interface DiscoverRoutesViewProps {
  routes: Route[];
  layouts: BusLayout[];
  trips: GroupTrip[];
  onStartTrip: (route: Route, departureId?: string) => void;
  onOpenTrip: (tripId: string) => void;
  onOpenJoinCode: () => void;
}

const HERO_IMAGE = '/src/assets/images/hero_squadbus_coach_1798697081340.jpg';

export function DiscoverRoutesView({
  routes,
  layouts,
  trips,
  onStartTrip,
  onOpenTrip,
  onOpenJoinCode,
}: DiscoverRoutesViewProps) {
  const [search, setSearch] = useState('');
  const [regionFilter, setRegionFilter] = useState<string>('all');
  const [selectedDepartureByRoute, setSelectedDepartureByRoute] = useState<Record<string, string>>({});
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const regions = useMemo(() => {
    const set = new Set(routes.map((r) => r.region));
    return ['all', ...Array.from(set)];
  }, [routes]);

  const filteredRoutes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return routes.filter((r) => {
      if (regionFilter !== 'all' && r.region !== regionFilter) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.origin.toLowerCase().includes(q) ||
        r.destination.toLowerCase().includes(q) ||
        r.region.toLowerCase().includes(q) ||
        r.subtitle.toLowerCase().includes(q)
      );
    });
  }, [routes, search, regionFilter]);

  return (
    <div className="space-y-12 pb-12">
      {/* Editorial Hero Split */}
      <section className="overflow-hidden rounded-2xl border border-[#E4E3DC] bg-white">
        <div className="grid grid-cols-1 items-stretch lg:grid-cols-12">
          <div className="flex flex-col justify-between p-8 sm:p-10 lg:col-span-6">
            <div className="space-y-4">
              <p className="text-xs font-medium tracking-wide text-[#0F5C4D]">
                Shared Coach Travel · West Coast Routes
              </p>
              <h1 className="font-display text-4xl font-semibold tracking-tight text-[#181B18] sm:text-5xl">
                Book the bus together, sit together, split the fare cleanly.
              </h1>
              <p className="max-w-xl text-base leading-relaxed text-[#585E59]">
                Create a shared trip room for friends or family, hold adjacent seats with one click, track everyone&apos;s pickup stop and RSVP, and settle up in one place.
              </p>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  const defaultRoute = routes[0];
                  if (defaultRoute) onStartTrip(defaultRoute);
                }}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0F5C4D] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#0B463A] whitespace-nowrap shrink-0"
              >
                Start a Group Trip
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onOpenJoinCode}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#E4E3DC] bg-white px-5 py-2.5 text-sm font-medium text-[#181B18] transition-colors hover:bg-[#EFEFE9] whitespace-nowrap shrink-0"
              >
                Join with Invite Code
              </button>
            </div>
          </div>

          <div className="relative min-h-[260px] bg-[#E7F2EE] lg:col-span-6 lg:min-h-[380px]">
            {!heroImgFailed ? (
              <img
                src={HERO_IMAGE}
                alt="Modern touring coach traveling along a scenic coastal highway"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="h-full w-full object-cover lg:absolute lg:inset-0"
              />
            ) : (
              <div className="flex h-full items-center justify-center p-8 text-center text-[#0F5C4D]">
                <div>
                  <p className="font-display text-2xl font-semibold">SquadBus Coaches</p>
                  <p className="mt-1 text-sm text-[#585E59]">18, 32, and 48-seat regional routes</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Full-width 4-column summary strip */}
        <div className="grid grid-cols-2 divide-y divide-[#E4E3DC] border-t border-[#E4E3DC] bg-[#FAFAF7] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="px-6 py-4">
            <p className="text-xs text-[#585E59]">Intercity Routes</p>
            <p className="mt-1 font-mono text-xl font-semibold text-[#181B18] tabular-nums">{routes.length}</p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-[#585E59]">Coach Layouts</p>
            <p className="mt-1 font-mono text-xl font-semibold text-[#181B18] tabular-nums">18 · 32 · 48</p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-[#585E59]">Active Group Trips</p>
            <p className="mt-1 font-mono text-xl font-semibold text-[#181B18] tabular-nums">{trips.length}</p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-[#585E59]">Starting Per Seat</p>
            <p className="mt-1 font-mono text-xl font-semibold text-[#181B18] tabular-nums">
              {formatCurrency(Math.min(...routes.map((r) => r.baseFareUsd)))}
            </p>
          </div>
        </div>
      </section>

      {/* Active Group Trip Rooms */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-[#181B18]">
              Active Group Trip Rooms
            </h2>
            <p className="mt-1 text-sm text-[#585E59]">
              Jump straight into a shared trip to view seats, confirm RSVPs, split payments, or open the boarding pass.
            </p>
          </div>
        </div>

        {trips.length === 0 ? (
          <div className="rounded-xl border border-[#E4E3DC] bg-white px-6 py-10 text-center">
            <p className="font-display text-lg font-semibold text-[#181B18]">No group trips yet</p>
            <p className="mt-1 text-sm text-[#585E59]">
              Pick any route below to spin up your first shared trip room and invite link.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {trips.map((trip) => {
              const route = routes.find((r) => r.id === trip.routeId);
              if (!route) return null;
              const layout = layouts.find((l) => l.id === trip.layoutId);
              const ledger = computeTripLedgerSummary(trip, route);
              const assignedCount = trip.passengers.filter((p) => Boolean(p.seatId)).length;

              return (
                <button
                  key={trip.id}
                  type="button"
                  onClick={() => onOpenTrip(trip.id)}
                  className="group flex flex-col justify-between rounded-xl border border-[#E4E3DC] bg-white p-6 text-left transition-colors hover:border-[#0F5C4D]/50 hover:bg-[#FCFDFC]"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#585E59]">
                      <span>
                        {route.title}
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        Bus {trip.busNumber}
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        {layout?.capacity ?? 0}-seat coach
                      </span>
                      <span className="font-mono font-medium text-[#0F5C4D] tabular-nums">
                        Code {trip.inviteCode}
                      </span>
                    </div>
                    <h3 className="font-display text-xl font-semibold text-[#181B18] group-hover:text-[#0F5C4D]">
                      {trip.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[#585E59]">
                      <span className="inline-flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5" />
                        {formatDisplayDate(trip.departureDate)}
                      </span>
                      <span className="inline-flex items-center gap-1.5 tabular-nums">
                        <Users className="h-3.5 w-3.5" />
                        {trip.passengers.length} members · {assignedCount} seated
                      </span>
                    </div>
                  </div>

                  <div className="mt-5 space-y-2">
                    <div className="flex items-center justify-between text-xs text-[#585E59]">
                      <span>
                        Collected{' '}
                        <span className="font-mono font-medium text-[#181B18] tabular-nums">
                          {formatCurrency(ledger.collectedUsd)}
                        </span>{' '}
                        of{' '}
                        <span className="font-mono tabular-nums">{formatCurrency(ledger.totalTripUsd)}</span>
                      </span>
                      <span className="font-mono font-medium text-[#0F5C4D] tabular-nums">
                        {ledger.progressPercent}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFEFE9]">
                      <div
                        className="h-full rounded-full bg-[#0F5C4D] transition-transform duration-300"
                        style={{ width: `${ledger.progressPercent}%` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Discover Routes Catalog */}
      <section className="space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="font-display text-2xl font-semibold tracking-tight text-[#181B18]">
              Discover Routes
            </h2>
            <p className="mt-1 text-sm text-[#585E59]">
              Compare departure times, bus layouts, and pickup stops across six direct regional corridors.
            </p>
          </div>

          <div className="relative w-full md:w-72">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#585E59]" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search city or region…"
              aria-label="Search routes"
              className="min-h-[42px] w-full rounded-lg border border-[#E4E3DC] bg-white pr-3 pl-9 text-sm text-[#181B18] placeholder:text-[#585E59]/70 focus:border-[#0F5C4D] focus:outline-none"
            />
          </div>
        </div>

        {/* Interactive Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#EFEFE9] p-1">
          {regions.map((reg) => {
            const active = regionFilter === reg;
            return (
              <button
                key={reg}
                type="button"
                onClick={() => setRegionFilter(reg)}
                className={`min-h-[36px] rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-[#181B18] shadow-xs'
                    : 'text-[#585E59] hover:text-[#181B18]'
                }`}
              >
                {reg === 'all' ? 'All Regions' : reg}
              </button>
            );
          })}
        </div>

        {filteredRoutes.length === 0 ? (
          <div className="rounded-xl border border-[#E4E3DC] bg-white px-6 py-12 text-center">
            <p className="font-display text-lg font-semibold text-[#181B18]">No matching routes</p>
            <p className="mt-1 text-sm text-[#585E59]">Try another city name or clear your region filter.</p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setRegionFilter('all');
              }}
              className="mt-4 rounded-lg border border-[#E4E3DC] px-4 py-2 text-sm font-medium text-[#181B18] hover:bg-[#EFEFE9]"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {filteredRoutes.map((route) => {
              const layout = layouts.find((l) => l.id === route.layoutId);
              const selectedDepId = selectedDepartureByRoute[route.id] ?? route.departures[0]?.id;
              const selectedFare = getRouteBaseFare(route, selectedDepId);

              return (
                <article
                  key={route.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-[#E4E3DC] bg-white"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-[#EFEFE9]">
                    <RouteArtwork route={route} />
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div className="space-y-3">
                      <div className="text-xs text-[#585E59]">
                        <span>{route.region}</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="tabular-nums">{formatDuration(route.durationMinutes)}</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span>{layout?.capacity ?? 0}-seat coach</span>
                      </div>

                      <div>
                        <h3 className="font-display text-xl font-semibold text-[#181B18]">
                          {route.title}
                        </h3>
                        <p className="mt-1 text-sm leading-relaxed text-[#585E59]">
                          {route.subtitle}
                        </p>
                      </div>

                      <div className="space-y-1.5 pt-1">
                        <p className="text-xs font-medium text-[#585E59]">Choose Departure</p>
                        <div className="flex flex-wrap gap-1.5">
                          {route.departures.map((dep) => {
                            const isSelected = dep.id === selectedDepId;
                            return (
                              <button
                                key={dep.id}
                                type="button"
                                onClick={() =>
                                  setSelectedDepartureByRoute((prev) => ({
                                    ...prev,
                                    [route.id]: dep.id,
                                  }))
                                }
                                className={`min-h-[34px] rounded-md border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                                  isSelected
                                    ? 'border-[#0F5C4D] bg-[#E7F2EE] font-medium text-[#0F5C4D]'
                                    : 'border-[#E4E3DC] bg-white text-[#181B18] hover:bg-[#EFEFE9]'
                                }`}
                              >
                                {dep.label.split(' ').slice(0, 2).join(' ')}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <p className="text-xs text-[#585E59]">
                        Pickups: {route.pickupStops.map((s) => s.name).join(' · ')}
                      </p>
                    </div>

                    <div className="mt-5 flex items-center justify-between border-t border-[#E4E3DC] pt-4">
                      <div>
                        <span className="font-mono text-lg font-semibold text-[#181B18] tabular-nums">
                          {formatCurrency(selectedFare)}
                        </span>
                        <span className="ml-1 text-xs text-[#585E59]">per seat</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onStartTrip(route, selectedDepId)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#0F5C4D] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#0B463A] whitespace-nowrap shrink-0"
                      >
                        Create Trip
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
