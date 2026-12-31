import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bus,
  Download,
  Lock,
  LogOut,
  MapPin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  AdminAuthStatus,
  AdminOverviewPayload,
  BusLayoutId,
  BusStatus,
  CharterBookingStatus,
  DriverStatus,
  GroupTrip,
} from '../../shared/types.ts';
import { computeTripLedgerSummary, formatCurrency, formatDisplayDate } from '../../shared/pricing.ts';
import { api } from '../lib/api.ts';

type AdminTab = 'overview' | 'bookings' | 'fleet' | 'drivers' | 'routes';

interface AdminPortalViewProps {
  token: string | null;
  onTokenChange: (token: string | null) => void;
  onSyncPublicData: () => Promise<void>;
  onOpenTripRoom: (tripId: string) => void;
  onToast: (tone: 'success' | 'error' | 'info', message: string) => void;
}

const BOOKING_STATUS_OPTIONS: Array<{ value: CharterBookingStatus; label: string }> = [
  { value: 'pending_review', label: 'Pending Review' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'dispatched', label: 'Dispatched' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

const BOOKING_STATUS_TEXT: Record<CharterBookingStatus, string> = {
  pending_review: 'text-[#B45309] font-medium',
  confirmed: 'text-[#0F5C4D] font-medium',
  dispatched: 'text-[#1D4ED8] font-medium',
  completed: 'text-[#15803D] font-medium',
  cancelled: 'text-[#B91C1C]',
};

export function AdminPortalView({
  token,
  onTokenChange,
  onSyncPublicData,
  onOpenTripRoom,
  onToast,
}: AdminPortalViewProps) {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirm, setAuthConfirm] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [bookingFilter, setBookingFilter] = useState<'all' | CharterBookingStatus>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Per-trip draft dispatch selections
  const [dispatchDrafts, setDispatchDrafts] = useState<
    Record<string, { busId: string; driverId: string; status: CharterBookingStatus; tripDays: number }>
  >({});

  // Fleet create form
  const [showBusForm, setShowBusForm] = useState(false);
  const [busUnit, setBusUnit] = useState('');
  const [busName, setBusName] = useState('');
  const [busLayout, setBusLayout] = useState<BusLayoutId>('coach-32');
  const [busPlate, setBusPlate] = useState('');
  const [busHub, setBusHub] = useState('');
  const [busRegion, setBusRegion] = useState('West Coast');
  const [busRate, setBusRate] = useState('1250');

  // Driver create form
  const [showDriverForm, setShowDriverForm] = useState(false);
  const [drvName, setDrvName] = useState('');
  const [drvEmail, setDrvEmail] = useState('');
  const [drvPhone, setDrvPhone] = useState('');
  const [drvLicense, setDrvLicense] = useState('');
  const [drvHub, setDrvHub] = useState('');
  const [drvRegion, setDrvRegion] = useState('West Coast');

  // Route create form
  const [showRouteForm, setShowRouteForm] = useState(false);
  const [rtOrigin, setRtOrigin] = useState('');
  const [rtDest, setRtDest] = useState('');
  const [rtTitle, setRtTitle] = useState('');
  const [rtRegion, setRtRegion] = useState('Midwest');
  const [rtDuration, setRtDuration] = useState('210');
  const [rtMiles, setRtMiles] = useState('145');
  const [rtFare, setRtFare] = useState('52');
  const [rtLayout, setRtLayout] = useState<BusLayoutId>('coach-32');
  const [rtStopName, setRtStopName] = useState('');
  const [rtStopAddr, setRtStopAddr] = useState('');

  const [editingFareRouteId, setEditingFareRouteId] = useState<string | null>(null);
  const [fareDraft, setFareDraft] = useState('');

  const seedDispatchDrafts = useCallback((trips: GroupTrip[]) => {
    const next: Record<
      string,
      { busId: string; driverId: string; status: CharterBookingStatus; tripDays: number }
    > = {};
    for (const t of trips) {
      next[t.id] = {
        busId: t.assignedBusId ?? '',
        driverId: t.assignedDriverId ?? '',
        status: t.bookingStatus ?? 'confirmed',
        tripDays: t.tripDays ?? 1,
      };
    }
    setDispatchDrafts(next);
  }, []);

  const loadStatus = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const status = await api.adminAuthStatus(token);
      setAuthStatus(status);
      if (token && !status.authenticated) {
        onTokenChange(null);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to check admin status.');
    } finally {
      setCheckingAuth(false);
    }
  }, [token, onTokenChange]);

  const loadOverview = useCallback(
    async (activeToken: string) => {
      setLoadingOverview(true);
      try {
        const data = await api.adminOverview(activeToken);
        setOverview(data);
        seedDispatchDrafts(data.trips);
      } catch (err) {
        const statusErr = err as Error & { status?: number };
        if (statusErr.status === 401) {
          onTokenChange(null);
          setOverview(null);
        } else {
          onToast('error', statusErr.message || 'Could not load operations data.');
        }
      } finally {
        setLoadingOverview(false);
      }
    },
    [onTokenChange, onToast, seedDispatchDrafts]
  );

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (token && authStatus?.authenticated) {
      void loadOverview(token);
    }
  }, [token, authStatus?.authenticated, loadOverview]);

  const filteredTrips = useMemo(() => {
    if (!overview) return [];
    if (bookingFilter === 'all') return overview.trips;
    return overview.trips.filter((t) => (t.bookingStatus ?? 'confirmed') === bookingFilter);
  }, [overview, bookingFilter]);

  async function handleSetup(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    if (authPassword.length < 8) {
      setAuthError('Password must be at least 8 characters.');
      return;
    }
    if (authPassword !== authConfirm) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthBusy(true);
    try {
      const session = await api.adminSetup(authPassword);
      setAuthPassword('');
      setAuthConfirm('');
      onTokenChange(session.token);
      setAuthStatus({ configured: true, source: 'claimed', authenticated: true });
      onToast('success', 'Admin password claimed. Signed in to Dispatch Portal.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not complete setup.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const session = await api.adminLogin(authPassword);
      setAuthPassword('');
      onTokenChange(session.token);
      setAuthStatus((prev) =>
        prev ? { ...prev, authenticated: true } : { configured: true, source: 'env', authenticated: true }
      );
      onToast('success', 'Signed in to Admin & Dispatch Portal.');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Incorrect admin passcode.');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleLogout() {
    if (token) {
      try {
        await api.adminLogout(token);
      } catch {
        // Token is discarded in memory regardless
      }
    }
    onTokenChange(null);
    setOverview(null);
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : null));
    onToast('info', 'Signed out of Admin Portal.');
  }

  async function runAdminMutation(
    idKey: string,
    fn: (tok: string) => Promise<AdminOverviewPayload>,
    successMsg: string,
    syncPublic = false
  ) {
    if (!token) return;
    setBusyId(idKey);
    try {
      const updated = await fn(token);
      setOverview(updated);
      seedDispatchDrafts(updated.trips);
      if (syncPublic) await onSyncPublicData();
      onToast('success', successMsg);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveDispatch(tripId: string) {
    const draft = dispatchDrafts[tripId];
    if (!draft) return;
    await runAdminMutation(
      `dispatch-${tripId}`,
      (tok) =>
        api.adminDispatchTrip(tok, tripId, {
          assignedBusId: draft.busId || null,
          assignedDriverId: draft.driverId || null,
          bookingStatus: draft.status,
          tripDays: Number(draft.tripDays) || 1,
        }),
      'Dispatch assignment saved.',
      true
    );
  }

  async function handleAddBus(e: React.FormEvent) {
    e.preventDefault();
    await runAdminMutation(
      'add-bus',
      (tok) =>
        api.adminCreateBus(tok, {
          unitCode: busUnit.trim(),
          name: busName.trim(),
          layoutId: busLayout,
          plateNumber: busPlate.trim(),
          homeHub: busHub.trim(),
          region: busRegion.trim(),
          status: 'active',
          mileage: 0,
          dailyCharterRateUsd: Number(busRate) || 1000,
        }),
      `Added bus ${busUnit.toUpperCase()} to fleet.`
    );
    setBusUnit('');
    setBusName('');
    setBusPlate('');
    setBusHub('');
    setShowBusForm(false);
  }

  async function handleAddDriver(e: React.FormEvent) {
    e.preventDefault();
    await runAdminMutation(
      'add-driver',
      (tok) =>
        api.adminCreateDriver(tok, {
          name: drvName.trim(),
          email: drvEmail.trim(),
          phone: drvPhone.trim(),
          licenseNumber: drvLicense.trim(),
          homeHub: drvHub.trim(),
          region: drvRegion.trim(),
          status: 'available',
        }),
      `Added driver ${drvName.trim()}.`
    );
    setDrvName('');
    setDrvEmail('');
    setDrvPhone('');
    setDrvLicense('');
    setDrvHub('');
    setShowDriverForm(false);
  }

  async function handleAddRoute(e: React.FormEvent) {
    e.preventDefault();
    await runAdminMutation(
      'add-route',
      (tok) =>
        api.adminCreateRoute(tok, {
          origin: rtOrigin.trim(),
          destination: rtDest.trim(),
          title: rtTitle.trim() || `${rtOrigin.trim()} to ${rtDest.trim()}`,
          region: rtRegion.trim(),
          durationMinutes: Number(rtDuration) || 180,
          distanceMiles: Number(rtMiles) || 120,
          baseFareUsd: Number(rtFare) || 49,
          layoutId: rtLayout,
          pickupStopName: rtStopName.trim(),
          pickupStopAddress: rtStopAddr.trim(),
        }),
      'New route published to customer catalog.',
      true
    );
    setRtOrigin('');
    setRtDest('');
    setRtTitle('');
    setRtStopName('');
    setRtStopAddr('');
    setShowRouteForm(false);
  }

  // Auth Gate
  if (checkingAuth) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-[#E4E3DC] bg-white p-8 text-center text-sm text-[#585E59]">
        Checking admin access…
      </div>
    );
  }

  if (!token || !authStatus?.authenticated) {
    const isFirstRun = authStatus?.source === 'none';
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-[#E4E3DC] bg-white p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#E7F2EE] text-[#0F5C4D]">
          {isFirstRun ? <ShieldCheck className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
        </div>
        <h1 className="mt-4 font-display text-2xl font-semibold text-[#181B18]">
          {isFirstRun ? 'Set Up Admin Portal' : 'Operations & Dispatch Sign-In'}
        </h1>
        <p className="mt-1.5 text-sm text-[#585E59]">
          {isFirstRun
            ? 'No admin passcode is set yet. Create your master password to lock and manage your fleet, drivers, routes, and bookings.'
            : authStatus?.source === 'env'
              ? 'Enter the ADMIN_PASSCODE configured in your server environment to manage operations.'
              : 'Enter your admin password to access fleet dispatch, drivers, routes, and bookings.'}
        </p>

        {authError && (
          <div className="mt-4 rounded-lg border border-[#B91C1C]/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
            {authError}
          </div>
        )}

        <form onSubmit={isFirstRun ? handleSetup : handleLogin} className="mt-5 space-y-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#181B18]">
              {isFirstRun ? 'Create Admin Password (min. 8 characters)' : 'Admin Passcode'}
            </span>
            <input
              type="password"
              required
              minLength={isFirstRun ? 8 : 1}
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              autoComplete={isFirstRun ? 'new-password' : 'current-password'}
              className="min-h-[42px] w-full rounded-lg border border-[#E4E3DC] px-3 text-sm"
            />
          </label>

          {isFirstRun && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#181B18]">Confirm Password</span>
              <input
                type="password"
                required
                minLength={8}
                value={authConfirm}
                onChange={(e) => setAuthConfirm(e.target.value)}
                autoComplete="new-password"
                className="min-h-[42px] w-full rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
            </label>
          )}

          <button
            type="submit"
            disabled={authBusy}
            className="min-h-[42px] w-full rounded-lg bg-[#0F5C4D] px-5 text-sm font-medium text-white hover:bg-[#0B463A] disabled:opacity-50"
          >
            {authBusy ? 'Verifying…' : isFirstRun ? 'Claim Admin Access' : 'Sign In'}
          </button>
        </form>

        <p className="mt-5 text-[11px] leading-relaxed text-[#585E59]">
          Verified exclusively on the server. Your session token stays in memory and clears when you sign out or refresh.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[#0F5C4D]">
            SquadBus Operations
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-[#181B18]">
            Admin &amp; Dispatch Portal
          </h1>
          <p className="mt-1 text-sm text-[#585E59]">
            Manage fleet units, drivers, regional routes, pricing, and multi-day charter bookings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadOverview(token)}
            disabled={loadingOverview}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3.5 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() =>
              api.adminExportBookingsCsv(token).catch((err) => onToast('error', err.message))
            }
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3.5 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9]"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3.5 text-xs font-medium text-[#585E59] hover:bg-[#EFEFE9] hover:text-[#181B18]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </section>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-[#EFEFE9] p-1">
        {(
          [
            { id: 'overview', label: 'Overview' },
            { id: 'bookings', label: `Bookings & Dispatch (${overview?.metrics.totalTrips ?? 0})` },
            { id: 'fleet', label: `Fleet (${overview?.metrics.fleetTotal ?? 0})` },
            { id: 'drivers', label: `Drivers (${overview?.metrics.driversTotal ?? 0})` },
            { id: 'routes', label: `Routes & Pricing (${overview?.routes.length ?? 0})` },
          ] as Array<{ id: AdminTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-white text-[#181B18] shadow-xs'
                : 'text-[#585E59] hover:text-[#181B18]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {!overview ? (
        <div className="rounded-2xl border border-[#E4E3DC] bg-white p-10 text-center text-sm text-[#585E59]">
          Loading operations overview…
        </div>
      ) : activeTab === 'overview' ? (
        <div className="space-y-8">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#E4E3DC] bg-white p-5">
              <p className="text-xs text-[#585E59]">Collected Revenue</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#0F5C4D] tabular-nums">
                {formatCurrency(overview.metrics.collectedRevenueUsd)}
              </p>
              <p className="mt-1 text-xs text-[#585E59] tabular-nums">
                of {formatCurrency(overview.metrics.totalRevenueUsd)} booked
              </p>
            </div>
            <div className="rounded-2xl border border-[#E4E3DC] bg-white p-5">
              <p className="text-xs text-[#585E59]">Active Charters</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#181B18] tabular-nums">
                {overview.metrics.activeTrips}
              </p>
              <p className="mt-1 text-xs text-[#585E59]">
                {overview.metrics.pendingReviewCount} pending review
              </p>
            </div>
            <div className="rounded-2xl border border-[#E4E3DC] bg-white p-5">
              <p className="text-xs text-[#585E59]">Fleet Ready</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#181B18] tabular-nums">
                {overview.metrics.fleetActive} / {overview.metrics.fleetTotal}
              </p>
              <p className="mt-1 text-xs text-[#585E59]">
                {overview.metrics.fleetMaintenance} in maintenance
              </p>
            </div>
            <div className="rounded-2xl border border-[#E4E3DC] bg-white p-5">
              <p className="text-xs text-[#585E59]">Seat Utilization</p>
              <p className="mt-1 font-mono text-2xl font-semibold text-[#181B18] tabular-nums">
                {overview.metrics.utilizationPercent}%
              </p>
              <p className="mt-1 text-xs text-[#585E59]">
                {overview.metrics.driversAvailable} drivers available
              </p>
            </div>
          </div>

          {/* Regional Breakdown */}
          <section className="overflow-hidden rounded-2xl border border-[#E4E3DC] bg-white">
            <div className="border-b border-[#E4E3DC] px-6 py-4">
              <h2 className="font-display text-lg font-semibold text-[#181B18]">
                Regional Operations
              </h2>
            </div>
            {overview.regionSummaries.length === 0 ? (
              <p className="px-6 py-8 text-sm text-[#585E59]">No active bookings recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#E4E3DC] bg-[#FAFAF7] text-xs text-[#585E59]">
                    <tr>
                      <th className="px-6 py-3 font-medium">Region</th>
                      <th className="px-6 py-3 font-medium text-right">Trips</th>
                      <th className="px-6 py-3 font-medium text-right">Passengers</th>
                      <th className="px-6 py-3 font-medium text-right">Collected</th>
                      <th className="px-6 py-3 font-medium text-right">Total Booked</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4E3DC]">
                    {overview.regionSummaries.map((reg) => (
                      <tr key={reg.region}>
                        <td className="px-6 py-3.5 font-medium text-[#181B18]">{reg.region}</td>
                        <td className="px-6 py-3.5 text-right font-mono tabular-nums">{reg.trips}</td>
                        <td className="px-6 py-3.5 text-right font-mono tabular-nums">{reg.passengers}</td>
                        <td className="px-6 py-3.5 text-right font-mono text-[#0F5C4D] tabular-nums">
                          {formatCurrency(reg.collectedUsd)}
                        </td>
                        <td className="px-6 py-3.5 text-right font-mono tabular-nums">
                          {formatCurrency(reg.totalUsd)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : activeTab === 'bookings' ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', ...BOOKING_STATUS_OPTIONS.map((o) => o.value)] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setBookingFilter(status)}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-medium ${
                    bookingFilter === status
                      ? 'bg-[#0F5C4D] text-white'
                      : 'border border-[#E4E3DC] bg-white text-[#585E59] hover:text-[#181B18]'
                  }`}
                >
                  {status === 'all'
                    ? 'All'
                    : BOOKING_STATUS_OPTIONS.find((o) => o.value === status)?.label}
                </button>
              ))}
            </div>
          </div>

          {filteredTrips.length === 0 ? (
            <div className="rounded-2xl border border-[#E4E3DC] bg-white p-10 text-center text-sm text-[#585E59]">
              No bookings match this filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredTrips.map((trip) => {
                const route = overview.routes.find((r) => r.id === trip.routeId);
                const ledger = route ? computeTripLedgerSummary(trip, route) : null;
                const draft = dispatchDrafts[trip.id] ?? {
                  busId: trip.assignedBusId ?? '',
                  driverId: trip.assignedDriverId ?? '',
                  status: trip.bookingStatus ?? 'confirmed',
                  tripDays: trip.tripDays ?? 1,
                };
                return (
                  <div
                    key={trip.id}
                    className="rounded-2xl border border-[#E4E3DC] bg-white p-6"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#585E59]">
                          <span className="font-mono font-semibold text-[#0F5C4D]">
                            {trip.inviteCode}
                          </span>
                          <span>·</span>
                          <span>{route?.region ?? 'General'}</span>
                          <span>·</span>
                          <span>{formatDisplayDate(trip.departureDate)}</span>
                          <span>·</span>
                          <span className="font-mono">{draft.tripDays} day{draft.tripDays > 1 ? 's' : ''}</span>
                        </div>
                        <h3 className="mt-1 font-display text-lg font-semibold text-[#181B18]">
                          {trip.name}
                        </h3>
                        <p className="text-xs text-[#585E59]">
                          {route?.title ?? trip.routeId} · {trip.passengers.length} passengers ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatCurrency(ledger?.collectedUsd ?? 0)} / {formatCurrency(ledger?.totalTripUsd ?? 0)}
                          </span>
                        </p>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className={`text-xs ${BOOKING_STATUS_TEXT[draft.status]}`}>
                          {BOOKING_STATUS_OPTIONS.find((o) => o.value === draft.status)?.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenTripRoom(trip.id)}
                          className="min-h-[34px] rounded-lg border border-[#E4E3DC] px-3 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9]"
                        >
                          Open Room
                        </button>
                      </div>
                    </div>

                    <div className="mt-5 grid gap-3 border-t border-[#E4E3DC] pt-4 sm:grid-cols-2 lg:grid-cols-5">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-medium text-[#585E59]">Assigned Bus</span>
                        <select
                          value={draft.busId}
                          onChange={(e) =>
                            setDispatchDrafts((prev) => ({
                              ...prev,
                              [trip.id]: { ...draft, busId: e.target.value },
                            }))
                          }
                          className="min-h-[38px] w-full rounded-lg border border-[#E4E3DC] bg-white px-2.5 text-xs"
                        >
                          <option value="">Unassigned</option>
                          {overview.fleetBuses.map((bus) => (
                            <option key={bus.id} value={bus.id}>
                              {bus.unitCode} · {bus.region} ({bus.status})
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[11px] font-medium text-[#585E59]">Assigned Driver</span>
                        <select
                          value={draft.driverId}
                          onChange={(e) =>
                            setDispatchDrafts((prev) => ({
                              ...prev,
                              [trip.id]: { ...draft, driverId: e.target.value },
                            }))
                          }
                          className="min-h-[38px] w-full rounded-lg border border-[#E4E3DC] bg-white px-2.5 text-xs"
                        >
                          <option value="">Unassigned</option>
                          {overview.drivers.map((drv) => (
                            <option key={drv.id} value={drv.id}>
                              {drv.name} · {drv.region} ({drv.status.replace('_', ' ')})
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[11px] font-medium text-[#585E59]">Booking Status</span>
                        <select
                          value={draft.status}
                          onChange={(e) =>
                            setDispatchDrafts((prev) => ({
                              ...prev,
                              [trip.id]: {
                                ...draft,
                                status: e.target.value as CharterBookingStatus,
                              },
                            }))
                          }
                          className="min-h-[38px] w-full rounded-lg border border-[#E4E3DC] bg-white px-2.5 text-xs"
                        >
                          {BOOKING_STATUS_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[11px] font-medium text-[#585E59]">Trip Days</span>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={draft.tripDays}
                          onChange={(e) =>
                            setDispatchDrafts((prev) => ({
                              ...prev,
                              [trip.id]: { ...draft, tripDays: Number(e.target.value) || 1 },
                            }))
                          }
                          className="min-h-[38px] w-full rounded-lg border border-[#E4E3DC] px-2.5 text-xs font-mono"
                        />
                      </label>

                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() => void handleSaveDispatch(trip.id)}
                          disabled={busyId === `dispatch-${trip.id}`}
                          className="min-h-[38px] w-full rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white hover:bg-[#0B463A] disabled:opacity-50"
                        >
                          {busyId === `dispatch-${trip.id}` ? 'Saving…' : 'Save Dispatch'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : activeTab === 'fleet' ? (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#181B18]">
              Fleet Buses &amp; Hubs
            </h2>
            <button
              type="button"
              onClick={() => setShowBusForm((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white hover:bg-[#0B463A]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Bus
            </button>
          </div>

          {showBusForm && (
            <form
              onSubmit={handleAddBus}
              className="grid gap-3 rounded-2xl border border-[#E4E3DC] bg-white p-5 sm:grid-cols-3"
            >
              <input
                required
                placeholder="Unit Code (e.g. SB-612)"
                value={busUnit}
                onChange={(e) => setBusUnit(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                placeholder="Bus Name / Model"
                value={busName}
                onChange={(e) => setBusName(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                placeholder="Plate Number"
                value={busPlate}
                onChange={(e) => setBusPlate(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                placeholder="Home Hub (e.g. Chicago, IL)"
                value={busHub}
                onChange={(e) => setBusHub(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                placeholder="Region"
                value={busRegion}
                onChange={(e) => setBusRegion(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <select
                value={busLayout}
                onChange={(e) => setBusLayout(e.target.value as BusLayoutId)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
              >
                {overview.layouts.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.capacity} seats)
                  </option>
                ))}
              </select>
              <input
                required
                type="number"
                min={100}
                placeholder="Daily Charter Rate (USD)"
                value={busRate}
                onChange={(e) => setBusRate(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm font-mono"
              />
              <div className="flex items-center gap-2 sm:col-span-2 sm:justify-end">
                <button
                  type="button"
                  onClick={() => setShowBusForm(false)}
                  className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === 'add-bus'}
                  className="min-h-[40px] rounded-lg bg-[#0F5C4D] px-5 text-xs font-medium text-white"
                >
                  Save Bus
                </button>
              </div>
            </form>
          )}

          <div className="overflow-hidden rounded-2xl border border-[#E4E3DC] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E4E3DC] bg-[#FAFAF7] text-xs text-[#585E59]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Unit</th>
                    <th className="px-5 py-3 font-medium">Model &amp; Plate</th>
                    <th className="px-5 py-3 font-medium">Hub / Region</th>
                    <th className="px-5 py-3 font-medium text-right">Daily Rate</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E3DC]">
                  {overview.fleetBuses.map((bus) => {
                    const layout = overview.layouts.find((l) => l.id === bus.layoutId);
                    return (
                      <tr key={bus.id}>
                        <td className="px-5 py-3.5 font-mono font-semibold text-[#0F5C4D]">
                          <span className="inline-flex items-center gap-1.5">
                            <Bus className="h-3.5 w-3.5" />
                            {bus.unitCode}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="font-medium text-[#181B18]">{bus.name}</div>
                          <div className="text-xs text-[#585E59]">
                            {layout?.capacity ?? '—'} seats · Plate{' '}
                            <span className="font-mono">{bus.plateNumber}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-xs text-[#585E59]">
                          <div className="font-medium text-[#181B18]">{bus.homeHub}</div>
                          <div>{bus.region}</div>
                        </td>
                        <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                          {formatCurrency(bus.dailyCharterRateUsd)}/day
                        </td>
                        <td className="px-5 py-3.5">
                          <select
                            value={bus.status}
                            aria-label={`Status for ${bus.unitCode}`}
                            onChange={(e) =>
                              void runAdminMutation(
                                `bus-${bus.id}`,
                                (tok) =>
                                  api.adminUpdateBus(tok, bus.id, {
                                    status: e.target.value as BusStatus,
                                  }),
                                `Updated ${bus.unitCode} status.`
                              )
                            }
                            className="min-h-[32px] rounded-md border border-[#E4E3DC] bg-white px-2 text-xs"
                          >
                            <option value="active">Active</option>
                            <option value="maintenance">Maintenance</option>
                            <option value="retired">Retired</option>
                          </select>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            aria-label={`Delete ${bus.unitCode}`}
                            onClick={() =>
                              void runAdminMutation(
                                `del-bus-${bus.id}`,
                                (tok) => api.adminDeleteBus(tok, bus.id),
                                `Removed ${bus.unitCode} from fleet.`
                              )
                            }
                            className="rounded-lg p-1.5 text-[#585E59] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : activeTab === 'drivers' ? (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#181B18]">
              Driver Roster
            </h2>
            <button
              type="button"
              onClick={() => setShowDriverForm((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white hover:bg-[#0B463A]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Driver
            </button>
          </div>

          {showDriverForm && (
            <form
              onSubmit={handleAddDriver}
              className="grid gap-3 rounded-2xl border border-[#E4E3DC] bg-white p-5 sm:grid-cols-3"
            >
              <input
                required
                placeholder="Full Name"
                value={drvName}
                onChange={(e) => setDrvName(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                type="email"
                placeholder="Email"
                value={drvEmail}
                onChange={(e) => setDrvEmail(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                placeholder="Phone"
                value={drvPhone}
                onChange={(e) => setDrvPhone(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                placeholder="CDL License #"
                value={drvLicense}
                onChange={(e) => setDrvLicense(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm font-mono"
              />
              <input
                required
                placeholder="Home Hub"
                value={drvHub}
                onChange={(e) => setDrvHub(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                placeholder="Region"
                value={drvRegion}
                onChange={(e) => setDrvRegion(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <div className="flex items-center justify-end gap-2 sm:col-span-3">
                <button
                  type="button"
                  onClick={() => setShowDriverForm(false)}
                  className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === 'add-driver'}
                  className="min-h-[40px] rounded-lg bg-[#0F5C4D] px-5 text-xs font-medium text-white"
                >
                  Save Driver
                </button>
              </div>
            </form>
          )}

          <div className="overflow-hidden rounded-2xl border border-[#E4E3DC] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E4E3DC] bg-[#FAFAF7] text-xs text-[#585E59]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Driver</th>
                    <th className="px-5 py-3 font-medium">License</th>
                    <th className="px-5 py-3 font-medium">Hub / Region</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E3DC]">
                  {overview.drivers.map((drv) => (
                    <tr key={drv.id}>
                      <td className="px-5 py-3.5">
                        <div className="inline-flex items-center gap-1.5 font-medium text-[#181B18]">
                          <Users className="h-3.5 w-3.5 text-[#0F5C4D]" />
                          {drv.name}
                        </div>
                        <div className="text-xs text-[#585E59]">
                          {drv.phone} · {drv.email}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-mono text-xs text-[#585E59]">
                        {drv.licenseNumber}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#585E59]">
                        <div className="font-medium text-[#181B18]">{drv.homeHub}</div>
                        <div>{drv.region}</div>
                      </td>
                      <td className="px-5 py-3.5">
                        <select
                          value={drv.status}
                          aria-label={`Status for ${drv.name}`}
                          onChange={(e) =>
                            void runAdminMutation(
                              `drv-${drv.id}`,
                              (tok) =>
                                api.adminUpdateDriver(tok, drv.id, {
                                  status: e.target.value as DriverStatus,
                                }),
                              `Updated ${drv.name} status.`
                            )
                          }
                          className="min-h-[32px] rounded-md border border-[#E4E3DC] bg-white px-2 text-xs"
                        >
                          <option value="available">Available</option>
                          <option value="assigned">Assigned</option>
                          <option value="off_duty">Off Duty</option>
                        </select>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          aria-label={`Delete ${drv.name}`}
                          onClick={() =>
                            void runAdminMutation(
                              `del-drv-${drv.id}`,
                              (tok) => api.adminDeleteDriver(tok, drv.id),
                              `Removed ${drv.name} from roster.`
                            )
                          }
                          className="rounded-lg p-1.5 text-[#585E59] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      ) : (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#181B18]">
              Routes &amp; Base Pricing Catalog
            </h2>
            <button
              type="button"
              onClick={() => setShowRouteForm((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white hover:bg-[#0B463A]"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Route
            </button>
          </div>

          {showRouteForm && (
            <form
              onSubmit={handleAddRoute}
              className="grid gap-3 rounded-2xl border border-[#E4E3DC] bg-white p-5 sm:grid-cols-3"
            >
              <input
                required
                placeholder="Origin City"
                value={rtOrigin}
                onChange={(e) => setRtOrigin(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                placeholder="Destination City"
                value={rtDest}
                onChange={(e) => setRtDest(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                placeholder="Route Title"
                value={rtTitle}
                onChange={(e) => setRtTitle(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                placeholder="Region (e.g. Northeast)"
                value={rtRegion}
                onChange={(e) => setRtRegion(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                type="number"
                min={1}
                placeholder="Base Fare USD"
                value={rtFare}
                onChange={(e) => setRtFare(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm font-mono"
              />
              <select
                value={rtLayout}
                onChange={(e) => setRtLayout(e.target.value as BusLayoutId)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
              >
                {overview.layouts.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <input
                required
                type="number"
                min={30}
                placeholder="Duration (minutes)"
                value={rtDuration}
                onChange={(e) => setRtDuration(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm font-mono"
              />
              <input
                required
                type="number"
                min={10}
                placeholder="Distance (miles)"
                value={rtMiles}
                onChange={(e) => setRtMiles(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm font-mono"
              />
              <input
                required
                placeholder="Primary Pickup Stop Name"
                value={rtStopName}
                onChange={(e) => setRtStopName(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm"
              />
              <input
                required
                placeholder="Pickup Stop Address"
                value={rtStopAddr}
                onChange={(e) => setRtStopAddr(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-3 text-sm sm:col-span-2"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRouteForm(false)}
                  className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === 'add-route'}
                  className="min-h-[40px] rounded-lg bg-[#0F5C4D] px-5 text-xs font-medium text-white"
                >
                  Publish Route
                </button>
              </div>
            </form>
          )}

          <div className="overflow-hidden rounded-2xl border border-[#E4E3DC] bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-[#E4E3DC] bg-[#FAFAF7] text-xs text-[#585E59]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Route</th>
                    <th className="px-5 py-3 font-medium">Region</th>
                    <th className="px-5 py-3 font-medium">Distance / Time</th>
                    <th className="px-5 py-3 font-medium text-right">Base Fare</th>
                    <th className="px-5 py-3 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E3DC]">
                  {overview.routes.map((rt) => (
                    <tr key={rt.id}>
                      <td className="px-5 py-3.5">
                        <div className="inline-flex items-center gap-1.5 font-medium text-[#181B18]">
                          <MapPin className="h-3.5 w-3.5 text-[#0F5C4D]" />
                          {rt.title}
                        </div>
                        <div className="text-xs text-[#585E59]">
                          {rt.origin} → {rt.destination}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#585E59]">{rt.region}</td>
                      <td className="px-5 py-3.5 text-xs text-[#585E59] tabular-nums">
                        {rt.distanceMiles} mi · {Math.round(rt.durationMinutes / 60 * 10) / 10} hr
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono tabular-nums">
                        {editingFareRouteId === rt.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              min={1}
                              value={fareDraft}
                              onChange={(e) => setFareDraft(e.target.value)}
                              className="w-20 rounded border border-[#E4E3DC] px-2 py-1 text-right text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const val = Number(fareDraft);
                                if (val > 0) {
                                  void runAdminMutation(
                                    `fare-${rt.id}`,
                                    (tok) => api.adminUpdateRoute(tok, rt.id, { baseFareUsd: val }),
                                    `Updated base fare for ${rt.title}.`,
                                    true
                                  );
                                }
                                setEditingFareRouteId(null);
                              }}
                              className="rounded bg-[#0F5C4D] px-2 py-1 text-[11px] font-medium text-white"
                            >
                              Save
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingFareRouteId(rt.id);
                              setFareDraft(String(rt.baseFareUsd));
                            }}
                            className="text-[#181B18] hover:text-[#0F5C4D] hover:underline"
                          >
                            {formatCurrency(rt.baseFareUsd)}
                          </button>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          aria-label={`Delete ${rt.title}`}
                          onClick={() =>
                            void runAdminMutation(
                              `del-rt-${rt.id}`,
                              (tok) => api.adminDeleteRoute(tok, rt.id),
                              `Removed route "${rt.title}".`,
                              true
                            )
                          }
                          className="rounded-lg p-1.5 text-[#585E59] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
