import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Bell,
  Clock,
  Copy,
  Download,
  Plus,
  Printer,
  QrCode,
  Settings,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AddOnKey,
  BusLayout,
  GroupTrip,
  PackingCategory,
  Passenger,
  PaymentMode,
  Route,
  RsvpStatus,
  SeatPreference,
  TripDayPhase,
} from '../../shared/types.ts';
import {
  ADD_ON_OPTIONS,
  computeTripLedgerSummary,
  formatCountdown,
  formatCurrency,
  formatDisplayDate,
  formatPickupArrival,
  formatRelativeTimeAgo,
  formatRsvpLabel,
  getArrivalTime,
  isSeatHoldExpired,
  SEAT_PREFERENCE_OPTIONS,
} from '../../shared/pricing.ts';
import { PollsPanel } from './PollsPanel.tsx';
import { PackingListPanel } from './PackingListPanel.tsx';
import { TripDayPanel } from './TripDayPanel.tsx';
import { TripSettingsModal } from './TripSettingsModal.tsx';

type RoomSubTab = 'manifest' | 'polls' | 'packing' | 'tripday';

interface TripRoomViewProps {
  trip: GroupTrip;
  route: Route;
  layout: BusLayout;
  role: 'organizer' | 'guest';
  onOpenSeatMap: () => void;
  onOpenSplitPay: () => void;
  onOpenBoardingPass: () => void;
  onOpenAssistant: () => void;
  onCopyInvite: () => void;
  onCopyText: (text: string, label: string) => void;
  onAddPassenger: (payload: {
    name: string;
    email: string;
    phone: string;
    pickupStopId: string;
    baggageCount: number;
    addOns: AddOnKey[];
    dietaryNotes: string;
    accessibilityNotes: string;
    seatPreferences?: SeatPreference[];
    sitWithPassengerId?: string | null;
    rsvpStatus: RsvpStatus;
    partyTag?: string;
  }) => Promise<void>;
  onUpdatePassenger: (
    passengerId: string,
    payload: {
      baggageCount?: number;
      rsvpStatus?: RsvpStatus;
      pickupStopId?: string;
      addOns?: AddOnKey[];
      dietaryNotes?: string;
      accessibilityNotes?: string;
      seatPreferences?: SeatPreference[];
      sitWithPassengerId?: string | null;
    }
  ) => Promise<void>;
  onRemovePassenger: (passengerId: string) => Promise<void>;
  onReleaseExpiredHolds: () => Promise<void>;
  onExtendHold: (passengerId: string, hours: number) => Promise<void>;
  onSwapSeats: (passengerAId: string, passengerBId: string) => Promise<void>;
  onUpdateTripNote: (note: string) => Promise<void>;
  onLogReminder: (payload: {
    recipientPassengerIds: string[];
    recipientNames: string[];
    channel: 'email' | 'sms' | 'copy';
    subject: string;
    message: string;
  }) => Promise<void>;
  onCreatePoll: (payload: {
    question: string;
    kind: 'departure' | 'pickup' | 'custom';
    options: Array<{ label: string; sublabel?: string; linkedDepartureId?: string }>;
  }) => Promise<void>;
  onVotePoll: (pollId: string, optionId: string, voterName: string) => Promise<void>;
  onClosePoll: (pollId: string, applyWinner: boolean) => Promise<void>;
  onAddPackingItem: (payload: {
    label: string;
    category: PackingCategory;
    quantity: number;
    assigneePassengerId?: string | null;
    notes?: string;
  }) => Promise<void>;
  onUpdatePackingItem: (
    itemId: string,
    payload: { packed?: boolean; assigneePassengerId?: string | null }
  ) => Promise<void>;
  onDeletePackingItem: (itemId: string) => Promise<void>;
  onUpdateTripDay: (payload: {
    phase?: TripDayPhase;
    currentStopId?: string | null;
    delayMinutes?: number;
    driverName?: string;
    driverPhone?: string;
    coachPlate?: string;
  }) => Promise<void>;
  onPostTripAlert: (payload: { message: string; stopId?: string | null; author?: string }) => Promise<void>;
  onUpdateTrip: (payload: {
    name?: string;
    occasion?: string;
    departureId?: string;
    seatHoldDeadline?: string;
    paymentMode?: PaymentMode;
    returnLeg?: { enabled: boolean; departureId: string; departureDate: string } | null;
  }) => Promise<void>;
  onDeleteTrip: () => Promise<void>;
}

function rsvpTextClass(status: RsvpStatus): string {
  switch (status) {
    case 'paid':
      return 'text-[#15803D] font-medium';
    case 'confirmed':
      return 'text-[#0F5C4D] font-medium';
    case 'holding':
      return 'text-[#B45309] font-medium';
    case 'invited':
      return 'text-[#585E59]';
  }
}

export function TripRoomView({
  trip,
  route,
  layout,
  role,
  onOpenSeatMap,
  onOpenSplitPay,
  onOpenBoardingPass,
  onOpenAssistant,
  onCopyInvite,
  onCopyText,
  onAddPassenger,
  onUpdatePassenger,
  onRemovePassenger,
  onReleaseExpiredHolds,
  onExtendHold,
  onSwapSeats,
  onUpdateTripNote,
  onLogReminder,
  onCreatePoll,
  onVotePoll,
  onClosePoll,
  onAddPackingItem,
  onUpdatePackingItem,
  onDeletePackingItem,
  onUpdateTripDay,
  onPostTripAlert,
  onUpdateTrip,
  onDeleteTrip,
}: TripRoomViewProps) {
  const [subTab, setSubTab] = useState<RoomSubTab>('manifest');
  const [statusFilter, setStatusFilter] = useState<'all' | RsvpStatus>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showSwapModal, setShowSwapModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [prefModalPassenger, setPrefModalPassenger] = useState<Passenger | null>(null);
  const [prefSelection, setPrefSelection] = useState<SeatPreference[]>([]);
  const [sitWithId, setSitWithId] = useState<string>('');
  const [nudgeTarget, setNudgeTarget] = useState<Passenger | null>(null);
  const [nudgeMessage, setNudgeMessage] = useState('');
  const [nudgeChannel, setNudgeChannel] = useState<'email' | 'sms'>('email');

  const [swapA, setSwapA] = useState('');
  const [swapB, setSwapB] = useState('');
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(trip.organizerNote);
  const [busy, setBusy] = useState(false);

  // Add member form state
  const [mName, setMName] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mStopId, setMStopId] = useState(route.pickupStops[0]?.id ?? '');
  const [mBags, setMBags] = useState(1);
  const [mAddOns, setMAddOns] = useState<AddOnKey[]>([]);
  const [mPrefs, setMPrefs] = useState<SeatPreference[]>([]);
  const [mSitWith, setMSitWith] = useState('');
  const [mDietary, setMDietary] = useState('');
  const [mAccess, setMAccess] = useState('');
  const [mParty, setMParty] = useState('');

  const ledger = useMemo(() => computeTripLedgerSummary(trip, route), [trip, route]);
  const departure = route.departures.find((d) => d.id === trip.departureId) ?? route.departures[0];
  const arrivalTime = getArrivalTime(route, trip.departureId);
  const returnDep = trip.returnLeg?.enabled
    ? route.departures.find((d) => d.id === trip.returnLeg?.departureId) ?? route.departures[0]
    : null;

  const countdown = formatCountdown(trip.seatHoldDeadline);
  const expiredCount = useMemo(
    () => trip.passengers.filter((p) => isSeatHoldExpired(p)).length,
    [trip.passengers]
  );

  const filteredPassengers = useMemo(() => {
    if (statusFilter === 'all') return trip.passengers;
    return trip.passengers.filter((p) => p.rsvpStatus === statusFilter);
  }, [trip.passengers, statusFilter]);

  const seatsAssigned = trip.passengers.filter((p) => Boolean(p.seatId)).length;
  const openPollsCount = (trip.polls ?? []).filter((p) => p.status === 'open').length;
  const unpackedCount = (trip.packingItems ?? []).filter((i) => !i.packed).length;

  async function submitAddPassenger(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onAddPassenger({
        name: mName.trim(),
        email: mEmail.trim(),
        phone: mPhone.trim(),
        pickupStopId: mStopId || route.pickupStops[0].id,
        baggageCount: mBags,
        addOns: mAddOns,
        seatPreferences: mPrefs,
        sitWithPassengerId: mSitWith || null,
        dietaryNotes: mDietary.trim(),
        accessibilityNotes: mAccess.trim(),
        rsvpStatus: 'invited',
        partyTag: mParty.trim() || undefined,
      });
      setMName('');
      setMEmail('');
      setMPhone('');
      setMBags(1);
      setMAddOns([]);
      setMPrefs([]);
      setMSitWith('');
      setMDietary('');
      setMAccess('');
      setMParty('');
      setShowAddForm(false);
    } finally {
      setBusy(false);
    }
  }

  async function handleSwapSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!swapA || !swapB || swapA === swapB) return;
    setBusy(true);
    try {
      await onSwapSeats(swapA, swapB);
      setShowSwapModal(false);
      setSwapA('');
      setSwapB('');
    } finally {
      setBusy(false);
    }
  }

  async function savePreferencesModal() {
    if (!prefModalPassenger) return;
    setBusy(true);
    try {
      await onUpdatePassenger(prefModalPassenger.id, {
        seatPreferences: prefSelection,
        sitWithPassengerId: sitWithId || null,
      });
      setPrefModalPassenger(null);
    } finally {
      setBusy(false);
    }
  }

  async function submitNudge(e: React.FormEvent) {
    e.preventDefault();
    if (!nudgeTarget || !nudgeMessage.trim()) return;
    setBusy(true);
    try {
      await onLogReminder({
        recipientPassengerIds: [nudgeTarget.id],
        recipientNames: [nudgeTarget.name],
        channel: nudgeChannel,
        subject: `Reminder for ${trip.name}`,
        message: nudgeMessage.trim(),
      });
      setNudgeTarget(null);
      setNudgeMessage('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8 pb-12">
      {/* Guest Deadline Banner */}
      {role === 'guest' && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0F5C4D]/25 bg-[#E7F2EE]/70 px-5 py-3 text-sm text-[#181B18]">
          <span>
            Confirm your seat before the deadline:{' '}
            <strong className={countdown.expired ? 'text-[#B91C1C]' : 'text-[#0F5C4D]'}>
              {countdown.label}
            </strong>
          </span>
          <button
            type="button"
            onClick={onOpenSplitPay}
            className="text-xs font-semibold text-[#0F5C4D] hover:underline"
          >
            View My Fare Share
          </button>
        </div>
      )}

      {/* Trip Room Summary Header */}
      <section className="rounded-2xl border border-[#E4E3DC] bg-white">
        <div className="flex flex-col gap-6 p-6 sm:p-8 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#585E59]">
              <span>{trip.occasion}</span>
              <span aria-hidden="true">·</span>
              <span>{route.title}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">{layout.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono">Bus {trip.busNumber}</span>
            </div>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-[#181B18] sm:text-4xl">
              {trip.name}
            </h1>
            <div className="space-y-1 text-sm text-[#585E59]">
              <p>
                Outbound: {formatDisplayDate(trip.departureDate)} ·{' '}
                <span className="font-mono text-[#181B18]">
                  {departure?.label.split(' ').slice(0, 2).join(' ')}
                </span>{' '}
                → <span className="font-mono text-[#181B18]">{arrivalTime}</span>
              </p>
              {trip.returnLeg?.enabled && returnDep && (
                <p>
                  Return: {formatDisplayDate(trip.returnLeg.departureDate)} ·{' '}
                  <span className="font-mono text-[#181B18]">
                    {returnDep.label.split(' ').slice(0, 2).join(' ')}
                  </span>{' '}
                  · Bus <span className="font-mono">{trip.returnLeg.busNumber}</span>
                </p>
              )}
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenBoardingPass}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0F5C4D] px-4 py-2 text-xs font-medium text-white hover:bg-[#0B463A] whitespace-nowrap shrink-0"
            >
              <QrCode className="h-4 w-4" />
              Boarding Pass
            </button>
            <button
              type="button"
              onClick={onCopyInvite}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3.5 py-2 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9] whitespace-nowrap shrink-0"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Invite
            </button>
            <a
              href={`/api/trips/${trip.id}/export/manifest.csv`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3.5 py-2 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3.5 py-2 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9] whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" />
              Print
            </button>
            {role === 'organizer' && (
              <button
                type="button"
                onClick={() => setShowSettingsModal(true)}
                aria-label="Trip settings"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3 py-2 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9] whitespace-nowrap shrink-0"
              >
                <Settings className="h-3.5 w-3.5" />
                Settings
              </button>
            )}
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 divide-y divide-[#E4E3DC] border-t border-[#E4E3DC] bg-[#FAFAF7] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="px-6 py-4">
            <p className="text-xs text-[#585E59]">Invite Code</p>
            <p className="mt-1 font-mono text-lg font-semibold text-[#0F5C4D] tracking-wide">
              {trip.inviteCode}
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-[#585E59]">Hold Deadline</p>
            <p
              className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                countdown.expired ? 'text-[#B91C1C]' : 'text-[#181B18]'
              }`}
            >
              {countdown.label}
            </p>
            {expiredCount > 0 && (
              <p className="mt-0.5 text-xs font-medium text-[#B45309]">
                {expiredCount} expired hold{expiredCount > 1 ? 's' : ''}
              </p>
            )}
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-[#585E59]">Seated (Outbound)</p>
            <p className="mt-1 font-mono text-lg font-semibold text-[#181B18] tabular-nums">
              {seatsAssigned} / {trip.passengers.length}
            </p>
            <button
              type="button"
              onClick={onOpenSeatMap}
              className="no-print mt-0.5 text-xs font-medium text-[#0F5C4D] hover:underline"
            >
              Open Seat Map
            </button>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-[#585E59]">Bus Fare Collected</p>
            <p className="mt-1 font-mono text-lg font-semibold text-[#181B18] tabular-nums">
              {formatCurrency(ledger.collectedUsd)}{' '}
              <span className="text-xs font-normal text-[#585E59]">
                / {formatCurrency(ledger.totalTripUsd)}
              </span>
            </p>
            <button
              type="button"
              onClick={onOpenSplitPay}
              className="no-print mt-0.5 text-xs font-medium text-[#0F5C4D] hover:underline"
            >
              Split-Pay ({ledger.progressPercent}%)
            </button>
          </div>
        </div>
      </section>

      {/* Trip Room Sub-Tabs */}
      <div className="no-print flex flex-wrap items-center gap-1 rounded-xl bg-[#EFEFE9] p-1">
        {(
          [
            { id: 'manifest', label: 'Manifest & Overview' },
            { id: 'polls', label: `Polls (${openPollsCount})` },
            { id: 'packing', label: `Packing List (${unpackedCount} left)` },
            { id: 'tripday', label: 'Trip Day & Updates' },
          ] as Array<{ id: RoomSubTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === tab.id
                ? 'bg-white text-[#181B18] shadow-xs'
                : 'text-[#585E59] hover:text-[#181B18]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'polls' ? (
        <PollsPanel
          trip={trip}
          route={route}
          role={role}
          onCreatePoll={onCreatePoll}
          onVote={onVotePoll}
          onClosePoll={onClosePoll}
        />
      ) : subTab === 'packing' ? (
        <PackingListPanel
          trip={trip}
          onAddItem={onAddPackingItem}
          onUpdateItem={onUpdatePackingItem}
          onDeleteItem={onDeletePackingItem}
        />
      ) : subTab === 'tripday' ? (
        <TripDayPanel
          trip={trip}
          route={route}
          role={role}
          onUpdateStatus={onUpdateTripDay}
          onPostAlert={onPostTripAlert}
          onCopyAddress={(addr) => onCopyText(addr, 'Pickup address copied.')}
          onPrint={() => window.print()}
        />
      ) : (
        <>
          {/* Organizer Note + Quick Actions */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="rounded-xl border border-[#E4E3DC] bg-white p-5 lg:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-[#181B18]">Organizer Note</h2>
                {role === 'organizer' && !editingNote && (
                  <button
                    type="button"
                    onClick={() => {
                      setNoteDraft(trip.organizerNote);
                      setEditingNote(true);
                    }}
                    className="no-print text-xs font-medium text-[#0F5C4D] hover:underline"
                  >
                    Edit Note
                  </button>
                )}
              </div>
              {editingNote ? (
                <div className="mt-3 space-y-2.5">
                  <textarea
                    rows={2}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    className="w-full rounded-lg border border-[#E4E3DC] px-3 py-2 text-sm"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await onUpdateTripNote(noteDraft.trim());
                        setEditingNote(false);
                      }}
                      className="rounded-lg bg-[#0F5C4D] px-3.5 py-1.5 text-xs font-medium text-white"
                    >
                      Save Note
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingNote(false)}
                      className="rounded-lg border border-[#E4E3DC] px-3.5 py-1.5 text-xs font-medium text-[#181B18]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <p className="mt-2 text-sm leading-relaxed text-[#585E59]">
                  {trip.organizerNote || 'No organizer notes posted yet.'}
                </p>
              )}
            </div>

            <div className="no-print flex flex-col justify-between rounded-xl border border-[#E4E3DC] bg-white p-5">
              <div>
                <h2 className="font-display text-base font-semibold text-[#181B18]">Need Seating Help?</h2>
                <p className="mt-1 text-sm text-[#585E59]">
                  Draft reminders, rebalance families together, or build your weekend plan.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAssistant}
                className="mt-4 inline-flex min-h-[40px] w-full items-center justify-center rounded-lg border border-[#0F5C4D]/30 bg-[#E7F2EE] px-4 py-2 text-xs font-semibold text-[#0F5C4D]"
              >
                Open AI Trip Assistant
              </button>
            </div>
          </div>

          {/* Passenger Manifest */}
          <section className="overflow-hidden rounded-2xl border border-[#E4E3DC] bg-white">
            <div className="flex flex-col gap-4 border-b border-[#E4E3DC] px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#181B18]">
                  Passenger Manifest
                </h2>
                <p className="mt-0.5 text-xs text-[#585E59]">
                  Includes outbound &amp; return seats, pickup times, preferences, hold extensions, and nudge history.
                </p>
              </div>

              <div className="no-print flex flex-wrap items-center gap-2">
                {role === 'organizer' && (
                  <>
                    <button
                      type="button"
                      onClick={onReleaseExpiredHolds}
                      disabled={expiredCount === 0}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3 py-1.5 text-xs font-medium text-[#181B18] disabled:opacity-45 whitespace-nowrap"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      Release Expired ({expiredCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const seated = trip.passengers.filter((p) => Boolean(p.seatId));
                        setSwapA(seated[0]?.id ?? '');
                        setSwapB(seated[1]?.id ?? '');
                        setShowSwapModal(true);
                      }}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3 py-1.5 text-xs font-medium text-[#181B18] whitespace-nowrap"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      Swap Seats
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowAddForm((prev) => !prev)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F5C4D] px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {role === 'organizer' ? 'Add Member' : 'RSVP / Join'}
                </button>
              </div>
            </div>

            {showAddForm && (
              <form onSubmit={submitAddPassenger} className="no-print border-b border-[#E4E3DC] bg-[#FAFAF7] p-6">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="font-display text-base font-semibold text-[#181B18]">
                    {role === 'organizer' ? 'Add Passenger' : 'Add Yourself to This Trip'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="rounded p-1 text-[#585E59] hover:bg-[#EFEFE9]"
                    aria-label="Close form"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <input
                    type="text"
                    required
                    placeholder="Full name"
                    value={mName}
                    onChange={(e) => setMName(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Email address"
                    value={mEmail}
                    onChange={(e) => setMEmail(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                  />
                  <input
                    type="tel"
                    placeholder="Phone (optional)"
                    value={mPhone}
                    onChange={(e) => setMPhone(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                  />
                  <select
                    value={mStopId}
                    onChange={(e) => setMStopId(e.target.value)}
                    aria-label="Pickup stop"
                    className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                  >
                    {route.pickupStops.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    placeholder="Dietary notes"
                    value={mDietary}
                    onChange={(e) => setMDietary(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                  />
                  <input
                    type="text"
                    placeholder="Accessibility notes"
                    value={mAccess}
                    onChange={(e) => setMAccess(e.target.value)}
                    className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                  />
                  <select
                    value={mSitWith}
                    onChange={(e) => setMSitWith(e.target.value)}
                    aria-label="Sit with preference"
                    className="min-h-[40px] rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                  >
                    <option value="">Sit with (optional)</option>
                    {trip.passengers.map((p) => (
                      <option key={p.id} value={p.id}>
                        Sit with {p.name}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Family / group tag"
                      value={mParty}
                      onChange={(e) => setMParty(e.target.value)}
                      className="min-h-[40px] flex-1 rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                    />
                    <input
                      type="number"
                      min={0}
                      max={5}
                      value={mBags}
                      onChange={(e) => setMBags(Number(e.target.value))}
                      aria-label="Bags count"
                      className="min-h-[40px] w-16 rounded-lg border border-[#E4E3DC] bg-white px-2 font-mono text-sm"
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-4 text-xs text-[#585E59]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>Seat prefs:</span>
                      {SEAT_PREFERENCE_OPTIONS.map((opt) => {
                        const checked = mPrefs.includes(opt.key);
                        return (
                          <label key={opt.key} className="inline-flex cursor-pointer items-center gap-1 text-[#181B18]">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setMPrefs((prev) =>
                                  checked ? prev.filter((k) => k !== opt.key) : [...prev, opt.key]
                                )
                              }
                              className="accent-[#0F5C4D]"
                            />
                            {opt.label}
                          </label>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span>Add-ons:</span>
                      {ADD_ON_OPTIONS.map((opt) => {
                        const checked = mAddOns.includes(opt.key);
                        return (
                          <label key={opt.key} className="inline-flex cursor-pointer items-center gap-1 text-[#181B18]">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setMAddOns((prev) =>
                                  checked ? prev.filter((k) => k !== opt.key) : [...prev, opt.key]
                                )
                              }
                              className="accent-[#0F5C4D]"
                            />
                            {opt.label}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-[40px] rounded-lg bg-[#0F5C4D] px-5 text-xs font-medium text-white"
                  >
                    {busy ? 'Saving…' : 'Save Member'}
                  </button>
                </div>
              </form>
            )}

            {/* Filter Bar */}
            <div className="no-print flex flex-wrap items-center gap-1 border-b border-[#E4E3DC] px-6 py-3">
              {(['all', 'invited', 'holding', 'confirmed', 'paid'] as const).map((status) => {
                const count =
                  status === 'all'
                    ? trip.passengers.length
                    : trip.passengers.filter((p) => p.rsvpStatus === status).length;
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`min-h-[34px] rounded-md px-3 text-xs font-medium ${
                      statusFilter === status
                        ? 'bg-[#E7F2EE] text-[#0F5C4D]'
                        : 'text-[#585E59] hover:bg-[#EFEFE9]'
                    }`}
                  >
                    {status === 'all' ? 'All' : formatRsvpLabel(status)}{' '}
                    <span className="font-mono tabular-nums">({count})</span>
                  </button>
                );
              })}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E4E3DC] bg-[#FAFAF7] text-xs font-medium text-[#585E59]">
                    <th className="px-6 py-3">Passenger</th>
                    <th className="px-4 py-3">Pickup Stop</th>
                    <th className="px-4 py-3">Seats</th>
                    <th className="px-4 py-3 text-right">Bags</th>
                    <th className="px-4 py-3">Preferences &amp; Notes</th>
                    <th className="px-4 py-3">RSVP</th>
                    <th className="no-print px-6 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E3DC]">
                  {filteredPassengers.map((p: Passenger) => {
                    const pickup = formatPickupArrival(route, trip.departureId, p.pickupStopId);
                    const expired = isSeatHoldExpired(p);
                    const sitWithMate = p.sitWithPassengerId
                      ? trip.passengers.find((m) => m.id === p.sitWithPassengerId)
                      : null;

                    return (
                      <tr key={p.id} className="hover:bg-[#FAFAF7]/70">
                        <td className="px-6 py-3.5 align-top">
                          <div className="font-medium text-[#181B18]">
                            {p.name}
                            {p.isOrganizer && (
                              <span className="ml-2 text-xs font-normal text-[#0F5C4D]">Organizer</span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs text-[#585E59]">
                            {p.email}
                            {p.lastNudgedAt && (
                              <span className="block text-[11px] text-[#B45309]">
                                Nudged {formatRelativeTimeAgo(p.lastNudgedAt)}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <div className="text-[#181B18]">{pickup.stop?.name ?? '—'}</div>
                          <div className="mt-0.5 font-mono text-xs text-[#585E59] tabular-nums">
                            {pickup.timeLabel}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <div className="font-mono text-xs tabular-nums">
                            <span className="font-semibold text-[#181B18]">
                              Out: {p.seatId ?? '—'}
                            </span>
                            {trip.returnLeg?.enabled && (
                              <span className="block text-[#585E59]">
                                Ret: {p.returnSeatId ?? '—'}
                              </span>
                            )}
                          </div>
                          {expired && (
                            <span className="text-[11px] font-medium text-[#B91C1C]">Hold expired</span>
                          )}
                        </td>

                        <td className="px-4 py-3.5 text-right align-top">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <span className="font-mono tabular-nums text-[#181B18]">{p.baggageCount}</span>
                            {role === 'organizer' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onUpdatePassenger(p.id, {
                                    baggageCount: Math.min(5, p.baggageCount + 1),
                                  })
                                }
                                title="Add extra bag (+$12)"
                                className="no-print inline-flex h-6 w-6 items-center justify-center rounded border border-[#E4E3DC] bg-white text-[#585E59]"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <div className="max-w-[210px] space-y-0.5 text-xs text-[#585E59]">
                            {p.seatPreferences?.length > 0 && (
                              <p className="text-[#0F5C4D]">
                                Prefs: {p.seatPreferences.map((k) => k.replace('_', ' ')).join(', ')}
                              </p>
                            )}
                            {sitWithMate && <p>Sit with: {sitWithMate.name}</p>}
                            {p.dietaryNotes && <p>Diet: {p.dietaryNotes}</p>}
                            {p.accessibilityNotes && <p>{p.accessibilityNotes}</p>}
                            <button
                              type="button"
                              onClick={() => {
                                setPrefModalPassenger(p);
                                setPrefSelection(p.seatPreferences ?? []);
                                setSitWithId(p.sitWithPassengerId ?? '');
                              }}
                              className="no-print inline-flex items-center gap-1 pt-0.5 text-[11px] font-medium text-[#0F5C4D] hover:underline"
                            >
                              <SlidersHorizontal className="h-3 w-3" />
                              Edit prefs
                            </button>
                          </div>
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <span className={`text-xs ${rsvpTextClass(p.rsvpStatus)}`}>
                            {formatRsvpLabel(p.rsvpStatus)}
                          </span>
                          {role === 'organizer' && p.rsvpStatus === 'holding' && (
                            <button
                              type="button"
                              onClick={() => void onExtendHold(p.id, 24)}
                              className="no-print mt-1 block text-[11px] font-medium text-[#0F5C4D] hover:underline"
                            >
                              +24h hold
                            </button>
                          )}
                        </td>

                        <td className="no-print px-6 py-3.5 text-right align-top">
                          {role === 'organizer' ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {p.rsvpStatus !== 'paid' && (
                                <button
                                  type="button"
                                  title={`Send reminder nudge to ${p.name}`}
                                  onClick={() => {
                                    setNudgeTarget(p);
                                    setNudgeMessage(
                                      `Hi ${p.name.split(' ')[0]}, quick reminder to confirm your seat for ${trip.name} before the deadline!`
                                    );
                                  }}
                                  className="rounded-md p-1.5 text-[#585E59] hover:bg-[#FEF3C7] hover:text-[#92400E]"
                                >
                                  <Bell className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <select
                                value={p.rsvpStatus}
                                aria-label={`Update RSVP for ${p.name}`}
                                onChange={(e) =>
                                  void onUpdatePassenger(p.id, {
                                    rsvpStatus: e.target.value as RsvpStatus,
                                  })
                                }
                                className="h-8 rounded-md border border-[#E4E3DC] bg-white px-2 text-xs"
                              >
                                <option value="invited">Invited</option>
                                <option value="holding">Holding</option>
                                <option value="confirmed">Confirmed</option>
                                <option value="paid">Paid</option>
                              </select>
                              {!p.isOrganizer && (
                                <button
                                  type="button"
                                  onClick={() => void onRemovePassenger(p.id)}
                                  className="rounded-md p-1.5 text-[#585E59] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-[#585E59]">View only</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Reminder / Nudge History */}
          {(trip.reminders ?? []).length > 0 && (
            <section className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
              <h2 className="font-display text-lg font-semibold text-[#181B18]">
                Reminder &amp; Nudge History
              </h2>
              <div className="mt-3 divide-y divide-[#E4E3DC]">
                {trip.reminders.map((rem) => (
                  <div key={rem.id} className="py-3 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-medium text-[#181B18]">
                        {rem.subject}{' '}
                        <span className="text-xs font-normal text-[#585E59]">
                          · to {rem.recipientNames.join(', ')}
                        </span>
                      </p>
                      <span className="font-mono text-xs text-[#585E59]">
                        {rem.channel.toUpperCase()} · {formatRelativeTimeAgo(rem.sentAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#585E59]">{rem.message}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Shared Itinerary */}
          <section className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold text-[#181B18]">
                Shared Trip Itinerary
              </h2>
              <button
                type="button"
                onClick={onOpenAssistant}
                className="no-print text-xs font-medium text-[#0F5C4D] hover:underline"
              >
                Draft stops with AI Assistant
              </button>
            </div>
            {trip.itinerary.length === 0 ? (
              <p className="mt-3 text-sm text-[#585E59]">
                No itinerary stops yet. Ask the AI Assistant to build a schedule around your {arrivalTime} arrival.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-[#E4E3DC]">
                {trip.itinerary.map((item) => (
                  <div key={item.id} className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-12">
                    <span className="font-mono text-xs font-medium text-[#0F5C4D] sm:col-span-2">
                      {item.time}
                    </span>
                    <div className="sm:col-span-10">
                      <p className="font-medium text-[#181B18]">
                        {item.title}
                        {item.location && (
                          <span className="ml-2 text-xs font-normal text-[#585E59]">
                            · {item.location}
                          </span>
                        )}
                      </p>
                      {item.notes && <p className="text-xs text-[#585E59]">{item.notes}</p>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* Edit Seat Preferences Modal */}
      {prefModalPassenger && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181B18]/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E4E3DC] bg-white p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[#181B18]">
                Seat Preferences — {prefModalPassenger.name}
              </h3>
              <button
                type="button"
                onClick={() => setPrefModalPassenger(null)}
                className="rounded-lg p-1.5 text-[#585E59]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap gap-2">
                {SEAT_PREFERENCE_OPTIONS.map((opt) => {
                  const active = prefSelection.includes(opt.key);
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() =>
                        setPrefSelection((prev) =>
                          active ? prev.filter((k) => k !== opt.key) : [...prev, opt.key]
                        )
                      }
                      className={`min-h-[36px] rounded-lg border px-3 text-xs font-medium ${
                        active
                          ? 'border-[#0F5C4D] bg-[#E7F2EE] text-[#0F5C4D]'
                          : 'border-[#E4E3DC] bg-white text-[#181B18]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <div>
                <label className="block text-xs font-medium text-[#181B18]">Sit with</label>
                <select
                  value={sitWithId}
                  onChange={(e) => setSitWithId(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                >
                  <option value="">No specific partner</option>
                  {trip.passengers
                    .filter((m) => m.id !== prefModalPassenger.id)
                    .map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPrefModalPassenger(null)}
                  className="min-h-[38px] rounded-lg border border-[#E4E3DC] px-4 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void savePreferencesModal()}
                  className="min-h-[38px] rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white"
                >
                  Save Preferences
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Send Nudge Modal */}
      {nudgeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181B18]/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E4E3DC] bg-white p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[#181B18]">
                Send Reminder to {nudgeTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => setNudgeTarget(null)}
                className="rounded-lg p-1.5 text-[#585E59]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitNudge} className="mt-4 space-y-4">
              <div className="inline-flex rounded-lg bg-[#EFEFE9] p-1">
                {(['email', 'sms'] as const).map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setNudgeChannel(ch)}
                    className={`min-h-[32px] rounded-md px-3.5 text-xs font-medium uppercase ${
                      nudgeChannel === ch ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
              <textarea
                rows={4}
                required
                value={nudgeMessage}
                onChange={(e) => setNudgeMessage(e.target.value)}
                className="w-full rounded-lg border border-[#E4E3DC] p-3 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setNudgeTarget(null)}
                  className="min-h-[38px] rounded-lg border border-[#E4E3DC] px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[38px] rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white"
                >
                  Log &amp; Send Nudge
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Swap Seats Modal */}
      {showSwapModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181B18]/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E4E3DC] bg-white p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[#181B18]">
                Swap Seats Between Members
              </h3>
              <button
                type="button"
                onClick={() => setShowSwapModal(false)}
                className="rounded-lg p-1.5 text-[#585E59]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSwapSubmit} className="mt-5 space-y-4">
              <select
                value={swapA}
                onChange={(e) => setSwapA(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
              >
                {trip.passengers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.seatId ? `Seat ${p.seatId}` : 'Unassigned'})
                  </option>
                ))}
              </select>
              <select
                value={swapB}
                onChange={(e) => setSwapB(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
              >
                {trip.passengers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.seatId ? `Seat ${p.seatId}` : 'Unassigned'})
                  </option>
                ))}
              </select>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSwapModal(false)}
                  className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !swapA || !swapB || swapA === swapB}
                  className="min-h-[40px] rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white disabled:opacity-50"
                >
                  Swap Seats
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <TripSettingsModal
        open={showSettingsModal}
        trip={trip}
        route={route}
        onClose={() => setShowSettingsModal(false)}
        onSave={onUpdateTrip}
        onDelete={onDeleteTrip}
      />
    </div>
  );
}
