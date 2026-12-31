import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Armchair,
  Compass,
  ShieldCheck,
  Sparkles,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  AddOnKey,
  AIAssistantProposal,
  BusLayout,
  ExpenseCategory,
  GroupTrip,
  ItineraryItem,
  PackingCategory,
  PaymentMode,
  Route,
  SeatSwapSuggestion,
  TravelLeg,
} from '../shared/types.ts';
import { api } from './lib/api.ts';
import { DiscoverRoutesView } from './components/DiscoverRoutesView.tsx';
import { TripRoomView } from './components/TripRoomView.tsx';
import { SeatMapView } from './components/SeatMapView.tsx';
import { SplitPayView } from './components/SplitPayView.tsx';
import { AssistantView } from './components/AssistantView.tsx';
import { CreateTripModal } from './components/CreateTripModal.tsx';
import { BoardingPassModal } from './components/BoardingPassModal.tsx';
import { AdminPortalView } from './components/AdminPortalView.tsx';
import { ToastBanner, type ToastMessage } from './components/ToastBanner.tsx';

type NavTab = 'discover' | 'room' | 'seats' | 'splitpay' | 'assistant' | 'admin';

const NAV_ITEMS: Array<{ id: NavTab; label: string; shortLabel: string; icon: typeof Compass }> = [
  { id: 'discover', label: 'Routes', shortLabel: 'Routes', icon: Compass },
  { id: 'room', label: 'Trip Room', shortLabel: 'Room', icon: Users },
  { id: 'seats', label: 'Seat Map', shortLabel: 'Seats', icon: Armchair },
  { id: 'splitpay', label: 'Split-Pay', shortLabel: 'Ledger', icon: Wallet },
  { id: 'assistant', label: 'Assistant', shortLabel: 'AI', icon: Sparkles },
  { id: 'admin', label: 'Admin', shortLabel: 'Admin', icon: ShieldCheck },
];

export default function App() {
  const [routes, setRoutes] = useState<Route[]>([]);
  const [layouts, setLayouts] = useState<BusLayout[]>([]);
  const [trips, setTrips] = useState<GroupTrip[]>([]);
  const [activeTripId, setActiveTripId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<NavTab>('discover');
  const [role, setRole] = useState<'organizer' | 'guest'>('organizer');
  // Admin Bearer token is kept exclusively in React memory (never persisted to localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [createModalState, setCreateModalState] = useState<{
    open: boolean;
    mode: 'create' | 'join';
    routeId?: string;
    departureId?: string;
  }>({ open: false, mode: 'create' });

  const [boardingOpen, setBoardingOpen] = useState(false);
  const [proposalsByTrip, setProposalsByTrip] = useState<Record<string, AIAssistantProposal[]>>({});
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((tone: ToastMessage['tone'], text: string) => {
    setToast({ id: Date.now(), tone, text });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.bootstrap();
      setRoutes(data.routes);
      setLayouts(data.layouts);
      setTrips(data.trips);

      const urlParams = new URLSearchParams(window.location.search);
      const joinCode = urlParams.get('join');
      if (joinCode) {
        const match = data.trips.find(
          (t) => t.inviteCode.toUpperCase() === joinCode.toUpperCase()
        );
        if (match) {
          setActiveTripId(match.id);
          setActiveTab('room');
        } else {
          setActiveTripId(data.trips[0]?.id ?? '');
        }
      } else {
        setActiveTripId((prev) =>
          prev && data.trips.some((t) => t.id === prev) ? prev : data.trips[0]?.id ?? ''
        );
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load SquadBus data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, [loadData]);

  const replaceTrip = useCallback((updated: GroupTrip) => {
    setTrips((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
  }, []);

  const activeTrip = useMemo(
    () => trips.find((t) => t.id === activeTripId) ?? trips[0] ?? null,
    [trips, activeTripId]
  );
  const activeRoute = useMemo(
    () => (activeTrip ? routes.find((r) => r.id === activeTrip.routeId) ?? null : null),
    [routes, activeTrip]
  );
  const activeLayout = useMemo(
    () => (activeTrip ? layouts.find((l) => l.id === activeTrip.layoutId) ?? null : null),
    [layouts, activeTrip]
  );

  const handleCopyText = useCallback(
    (text: string, message: string) => {
      if (navigator.clipboard?.writeText) {
        navigator.clipboard
          .writeText(text)
          .then(() => showToast('success', message))
          .catch(() => showToast('info', 'Copy permission unavailable — select text manually.'));
      } else {
        showToast('info', text);
      }
    },
    [showToast]
  );

  const handleUpdateTrip = async (payload: Parameters<typeof api.updateTrip>[1]) => {
    if (!activeTrip) return;
    const updated = await api.updateTrip(activeTrip.id, payload);
    replaceTrip(updated);
    showToast('success', 'Trip settings saved.');
  };

  const handleDeleteTrip = async () => {
    if (!activeTrip) return;
    const deletedId = activeTrip.id;
    const deletedName = activeTrip.name;
    await api.deleteTrip(deletedId);
    const remaining = trips.filter((t) => t.id !== deletedId);
    setTrips(remaining);
    setProposalsByTrip((prev) => {
      const next = { ...prev };
      delete next[deletedId];
      return next;
    });
    if (remaining.length > 0) {
      setActiveTripId(remaining[0].id);
    } else {
      setActiveTripId('');
      setActiveTab('discover');
    }
    showToast('info', `Deleted "${deletedName}".`);
  };

  const handleCreateTrip = async (payload: Parameters<typeof api.createTrip>[0]) => {
    const created = await api.createTrip(payload);
    setTrips((prev) => [created, ...prev]);
    setActiveTripId(created.id);
    setActiveTab('room');
    setRole('organizer');
    showToast('success', `Trip created! Share invite code ${created.inviteCode} with your group.`);
  };

  const handleJoinByCode = async (code: string) => {
    const found = await api.findTripByCode(code);
    setTrips((prev) => (prev.some((t) => t.id === found.id) ? prev : [found, ...prev]));
    setActiveTripId(found.id);
    setActiveTab('room');
    setRole('guest');
    showToast('success', `Joined ${found.name} (${found.inviteCode}).`);
    return found;
  };

  const guardTrip = async (fn: (tripId: string) => Promise<void>) => {
    if (!activeTrip) return;
    try {
      await fn(activeTrip.id);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Action failed.');
      throw err;
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F6F2] text-[#181B18]">
      {/* Strict 3-Zone Top Navigation Header */}
      <header className="sticky top-0 z-40 border-b border-[#E4E3DC] bg-[#F6F6F2]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-8 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => setActiveTab('discover')}
            className="font-display text-xl font-bold tracking-tight text-[#181B18] whitespace-nowrap shrink-0"
          >
            SquadBus
          </button>

          <nav className="hidden items-center gap-6 md:flex" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`border-b-2 py-5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#0F5C4D] text-[#0F5C4D]'
                      : 'border-transparent text-[#585E59] hover:text-[#181B18]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() =>
              setCreateModalState({ open: true, mode: 'create', routeId: routes[0]?.id })
            }
            className="min-h-[38px] rounded-lg bg-[#0F5C4D] px-4 py-2 text-xs font-medium text-white hover:bg-[#0B463A] whitespace-nowrap shrink-0"
          >
            New Trip
          </button>
        </div>
      </header>

      {/* Workspace Bar */}
      {!loading && !loadError && activeTab !== 'discover' && activeTab !== 'admin' && activeTrip && (
        <div className="no-print border-b border-[#E4E3DC] bg-white">
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={activeTrip.id}
                onChange={(e) => setActiveTripId(e.target.value)}
                aria-label="Active group trip"
                className="min-h-[36px] max-w-[260px] truncate rounded-lg border border-[#E4E3DC] bg-[#FAFAF7] px-3 text-xs font-medium text-[#181B18]"
              >
                {trips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.inviteCode})
                  </option>
                ))}
              </select>

              <div className="inline-flex rounded-lg bg-[#EFEFE9] p-0.5">
                <button
                  type="button"
                  onClick={() => setRole('organizer')}
                  className={`min-h-[30px] rounded-md px-3 text-xs font-medium ${
                    role === 'organizer' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
                  }`}
                >
                  Organizer View
                </button>
                <button
                  type="button"
                  onClick={() => setRole('guest')}
                  className={`min-h-[30px] rounded-md px-3 text-xs font-medium ${
                    role === 'guest' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
                  }`}
                >
                  Guest View
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCreateModalState({ open: true, mode: 'join' })}
              className="inline-flex min-h-[34px] items-center rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs font-medium text-[#585E59] hover:bg-[#EFEFE9] hover:text-[#181B18]"
            >
              Join by Code
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-[1200px] px-4 pt-8 pb-24 sm:px-6 md:pb-12">
        {loading ? (
          <div className="space-y-6">
            <div className="h-72 rounded-2xl border border-[#E4E3DC] bg-white p-8" />
          </div>
        ) : loadError ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-[#B91C1C]/30 bg-white p-8 text-center">
            <AlertCircle className="mx-auto h-8 w-8 text-[#B91C1C]" />
            <h2 className="mt-3 font-display text-xl font-semibold">Couldn&apos;t load SquadBus</h2>
            <p className="mt-1 text-sm text-[#585E59]">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadData()}
              className="mt-5 min-h-[42px] rounded-lg bg-[#0F5C4D] px-5 text-sm font-medium text-white"
            >
              Retry
            </button>
          </div>
        ) : activeTab === 'admin' ? (
          <AdminPortalView
            token={adminToken}
            onTokenChange={setAdminToken}
            onSyncPublicData={loadData}
            onOpenTripRoom={(tripId) => {
              setActiveTripId(tripId);
              setActiveTab('room');
            }}
            onToast={showToast}
          />
        ) : activeTab === 'discover' ? (
          <DiscoverRoutesView
            routes={routes}
            layouts={layouts}
            trips={trips}
            onStartTrip={(route, departureId) =>
              setCreateModalState({ open: true, mode: 'create', routeId: route.id, departureId })
            }
            onOpenTrip={(tripId) => {
              setActiveTripId(tripId);
              setActiveTab('room');
            }}
            onOpenJoinCode={() => setCreateModalState({ open: true, mode: 'join' })}
          />
        ) : !activeTrip || !activeRoute || !activeLayout ? (
          <div className="mx-auto max-w-lg rounded-2xl border border-[#E4E3DC] bg-white p-10 text-center">
            <h2 className="font-display text-xl font-semibold">No active group trip selected</h2>
            <p className="mt-2 text-sm text-[#585E59]">
              Start a new group charter or join an existing trip using an invite code.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => setCreateModalState({ open: true, mode: 'create', routeId: routes[0]?.id })}
                className="min-h-[42px] rounded-lg bg-[#0F5C4D] px-5 text-sm font-medium text-white hover:bg-[#0B463A]"
              >
                Create Group Trip
              </button>
              <button
                type="button"
                onClick={() => setCreateModalState({ open: true, mode: 'join' })}
                className="min-h-[42px] rounded-lg border border-[#E4E3DC] bg-white px-5 text-sm font-medium text-[#181B18] hover:bg-[#EFEFE9]"
              >
                Join with Code
              </button>
            </div>
          </div>
        ) : activeTab === 'room' ? (
          <TripRoomView
            trip={activeTrip}
            route={activeRoute}
            layout={activeLayout}
            role={role}
            onOpenSeatMap={() => setActiveTab('seats')}
            onOpenSplitPay={() => setActiveTab('splitpay')}
            onOpenBoardingPass={() => setBoardingOpen(true)}
            onOpenAssistant={() => setActiveTab('assistant')}
            onCopyInvite={() =>
              handleCopyText(
                `${window.location.origin}/?join=${activeTrip.inviteCode}`,
                `Invite link copied (Code: ${activeTrip.inviteCode}).`
              )
            }
            onCopyText={handleCopyText}
            onAddPassenger={(payload) =>
              guardTrip(async (tripId) => {
                const updated = await api.addPassenger(tripId, payload);
                replaceTrip(updated);
                showToast('success', `${payload.name} added to ${activeTrip.name}.`);
              })
            }
            onUpdatePassenger={(pid, payload) =>
              guardTrip(async (tripId) => {
                const updated = await api.updatePassenger(tripId, pid, payload);
                replaceTrip(updated);
                showToast('success', 'Passenger updated.');
              })
            }
            onRemovePassenger={(pid) =>
              guardTrip(async (tripId) => {
                const updated = await api.removePassenger(tripId, pid);
                replaceTrip(updated);
                showToast('info', 'Passenger removed and seat released.');
              })
            }
            onReleaseExpiredHolds={() =>
              guardTrip(async (tripId) => {
                const res = await api.releaseExpiredHolds(tripId);
                replaceTrip(res.trip);
                showToast(
                  res.releasedCount > 0 ? 'success' : 'info',
                  res.releasedCount > 0
                    ? `Released ${res.releasedCount} expired hold(s): ${res.releasedSeatIds.join(', ')}.`
                    : 'No expired seat holds to release.'
                );
              })
            }
            onExtendHold={(pid, hours) =>
              guardTrip(async (tripId) => {
                const updated = await api.extendHold(tripId, pid, hours);
                replaceTrip(updated);
                showToast('success', `Seat hold extended by +${hours}h.`);
              })
            }
            onSwapSeats={(aId, bId) =>
              guardTrip(async (tripId) => {
                const updated = await api.swapSeats(tripId, aId, bId, 'outbound');
                replaceTrip(updated);
                showToast('success', 'Seats swapped cleanly.');
              })
            }
            onUpdateTripNote={(note) =>
              guardTrip(async (tripId) => {
                const updated = await api.updateTrip(tripId, { organizerNote: note });
                replaceTrip(updated);
                showToast('success', 'Organizer note updated.');
              })
            }
            onLogReminder={(payload) =>
              guardTrip(async (tripId) => {
                const updated = await api.logReminder(tripId, payload);
                replaceTrip(updated);
                showToast('success', `Reminder logged for ${payload.recipientNames.join(', ')}.`);
              })
            }
            onCreatePoll={(payload) =>
              guardTrip(async (tripId) => {
                const updated = await api.createPoll(tripId, payload);
                replaceTrip(updated);
                showToast('success', 'Group poll launched.');
              })
            }
            onVotePoll={(pollId, optionId, voterName) =>
              guardTrip(async (tripId) => {
                const updated = await api.votePoll(tripId, pollId, optionId, voterName);
                replaceTrip(updated);
                showToast('success', `Vote recorded for ${voterName}.`);
              })
            }
            onClosePoll={(pollId, applyWinner) =>
              guardTrip(async (tripId) => {
                const res = await api.closePoll(tripId, pollId, applyWinner);
                replaceTrip(res.trip);
                showToast(
                  'success',
                  res.appliedDepartureLabel
                    ? `Poll closed! Switched trip to ${res.appliedDepartureLabel}.`
                    : 'Poll closed.'
                );
              })
            }
            onAddPackingItem={(payload) =>
              guardTrip(async (tripId) => {
                const updated = await api.addPackingItem(tripId, payload);
                replaceTrip(updated);
                showToast('success', `Added "${payload.label}" to packing list.`);
              })
            }
            onUpdatePackingItem={(itemId, payload) =>
              guardTrip(async (tripId) => {
                const updated = await api.updatePackingItem(tripId, itemId, payload);
                replaceTrip(updated);
              })
            }
            onDeletePackingItem={(itemId) =>
              guardTrip(async (tripId) => {
                const updated = await api.deletePackingItem(tripId, itemId);
                replaceTrip(updated);
                showToast('info', 'Packing item removed.');
              })
            }
            onUpdateTripDay={(payload) =>
              guardTrip(async (tripId) => {
                const updated = await api.updateTripDay(tripId, payload);
                replaceTrip(updated);
                showToast('success', 'Trip day status updated.');
              })
            }
            onPostTripAlert={(payload) =>
              guardTrip(async (tripId) => {
                const updated = await api.postTripAlert(tripId, payload);
                replaceTrip(updated);
                showToast('success', 'Curbside alert posted.');
              })
            }
            onUpdateTrip={handleUpdateTrip}
            onDeleteTrip={handleDeleteTrip}
          />
        ) : activeTab === 'seats' ? (
          <SeatMapView
            trip={activeTrip}
            route={activeRoute}
            layout={activeLayout}
            role={role}
            onAssignSeat={(pid, seatId, leg: TravelLeg) =>
              guardTrip(async (tripId) => {
                const updated = await api.assignSeat(tripId, pid, seatId, 24, leg);
                replaceTrip(updated);
                const person = updated.passengers.find((p) => p.id === pid);
                showToast('success', `Seat ${seatId} (${leg}) assigned to ${person?.name ?? 'passenger'}.`);
              })
            }
            onReleaseSeat={(pid, leg: TravelLeg) =>
              guardTrip(async (tripId) => {
                const updated = await api.releaseSeat(tripId, pid, leg);
                replaceTrip(updated);
                showToast('info', `Seat released on ${leg} leg.`);
              })
            }
            onFindAdjacent={async (payload) => {
              const res = await api.findAdjacentSeats(activeTrip.id, payload);
              if (payload.holdForPassengerIds && payload.holdForPassengerIds.length > 0) {
                replaceTrip(res.trip);
                showToast('success', `Held seats together: ${res.result.seatIds.join(', ')}.`);
              }
              return res.result;
            }}
            onSwapSeats={(aId, bId, leg: TravelLeg) =>
              guardTrip(async (tripId) => {
                const updated = await api.swapSeats(tripId, aId, bId, leg);
                replaceTrip(updated);
                showToast('success', `Swapped seats on ${leg} leg.`);
              })
            }
            onRebalance={async (leg: TravelLeg, includePaid: boolean) => {
              const res = await api.rebalanceSeats(activeTrip.id, leg, includePaid);
              replaceTrip(res.trip);
              showToast(
                res.movedCount > 0 ? 'success' : 'info',
                res.movedCount > 0
                  ? `Rebalanced ${res.movedCount} seat(s) to match preferences.`
                  : 'Seats are already balanced for preferences.'
              );
              return res;
            }}
          />
        ) : activeTab === 'splitpay' ? (
          <SplitPayView
            trip={activeTrip}
            route={activeRoute}
            role={role}
            onChangePaymentMode={(mode: PaymentMode) =>
              guardTrip(async (tripId) => {
                const updated = await api.updateTrip(tripId, { paymentMode: mode });
                replaceTrip(updated);
                showToast('success', `Switched payment mode.`);
              })
            }
            onUpdatePassengerAddOns={(pid: string, addOns: AddOnKey[]) =>
              guardTrip(async (tripId) => {
                const updated = await api.updatePassenger(tripId, pid, { addOns });
                replaceTrip(updated);
                showToast('success', 'Add-ons updated.');
              })
            }
            onPay={async (payload) => {
              const res = await api.pay(activeTrip.id, payload);
              replaceTrip(res.trip);
              showToast('success', `Payment recorded! Receipt ${res.receiptNumber}.`);
              return { receiptNumber: res.receiptNumber, amountPaidUsd: res.amountPaidUsd };
            }}
            onMarkStatus={(pid, status) =>
              guardTrip(async (tripId) => {
                const updated = await api.markPaymentStatus(tripId, pid, status);
                replaceTrip(updated);
                showToast('info', `Payment marked ${status}.`);
              })
            }
            onAddExpense={(payload: {
              title: string;
              category: ExpenseCategory;
              paidByPassengerId: string;
              amountUsd: number;
              splitPassengerIds: string[];
              notes?: string;
            }) =>
              guardTrip(async (tripId) => {
                const updated = await api.addExpense(tripId, payload);
                replaceTrip(updated);
                showToast('success', `Expense "${payload.title}" added.`);
              })
            }
            onDeleteExpense={(expId) =>
              guardTrip(async (tripId) => {
                const updated = await api.deleteExpense(tripId, expId);
                replaceTrip(updated);
                showToast('info', 'Expense removed.');
              })
            }
          />
        ) : (
          <AssistantView
            trip={activeTrip}
            route={activeRoute}
            layout={activeLayout}
            proposals={proposalsByTrip[activeTrip.id] ?? []}
            onAsk={async (prompt) => {
              const proposal = await api.askAssistant(activeTrip.id, prompt);
              setProposalsByTrip((prev) => ({
                ...prev,
                [activeTrip.id]: [proposal, ...(prev[activeTrip.id] ?? [])],
              }));
            }}
            onApplySeatSwaps={async (proposalId: string, swaps: SeatSwapSuggestion[]) => {
              try {
                const updated = await api.applySeatSwaps(activeTrip.id, swaps, 'outbound');
                replaceTrip(updated);
                setProposalsByTrip((prev) => ({
                  ...prev,
                  [activeTrip.id]: (prev[activeTrip.id] ?? []).map((p) =>
                    p.id === proposalId ? { ...p, applied: true } : p
                  ),
                }));
                showToast('success', 'AI seat moves applied cleanly.');
              } catch (err) {
                showToast('error', err instanceof Error ? err.message : 'Could not apply seat moves.');
              }
            }}
            onApplyItinerary={async (proposalId: string, items: ItineraryItem[]) => {
              try {
                const updated = await api.applyItinerary(activeTrip.id, items);
                replaceTrip(updated);
                setProposalsByTrip((prev) => ({
                  ...prev,
                  [activeTrip.id]: (prev[activeTrip.id] ?? []).map((p) =>
                    p.id === proposalId ? { ...p, applied: true } : p
                  ),
                }));
                showToast('success', 'Itinerary stops added to Trip Room.');
              } catch (err) {
                showToast('error', err instanceof Error ? err.message : 'Could not apply itinerary.');
              }
            }}
            onLogReminderDraft={async (proposalId, draft) => {
              try {
                const recipientPassengerIds = activeTrip.passengers
                  .filter((p) =>
                    draft.recipientNames.some((n) => n.toLowerCase() === p.name.toLowerCase())
                  )
                  .map((p) => p.id);
                const updated = await api.logReminder(activeTrip.id, {
                  recipientPassengerIds,
                  recipientNames:
                    draft.recipientNames.length > 0 ? draft.recipientNames : ['Unpaid Members'],
                  channel: 'email',
                  subject: draft.subject,
                  message: draft.message,
                });
                replaceTrip(updated);
                setProposalsByTrip((prev) => ({
                  ...prev,
                  [activeTrip.id]: (prev[activeTrip.id] ?? []).map((p) =>
                    p.id === proposalId ? { ...p, applied: true } : p
                  ),
                }));
                showToast('success', 'Reminder logged to Nudge History in Trip Room.');
              } catch (err) {
                showToast('error', err instanceof Error ? err.message : 'Could not log reminder.');
              }
            }}
            onDismissProposal={(proposalId: string) => {
              setProposalsByTrip((prev) => ({
                ...prev,
                [activeTrip.id]: (prev[activeTrip.id] ?? []).filter((p) => p.id !== proposalId),
              }));
            }}
            onCopyText={handleCopyText}
          />
        )}
      </main>

      <footer className="hidden border-t border-[#E4E3DC] bg-[#F6F6F2] py-6 md:block">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between px-6 text-xs text-[#585E59]">
          <span>© {new Date().getFullYear()} SquadBus · Group Coach Travel &amp; Shared Trip Planning</span>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setActiveTab('discover')}
              className="hover:text-[#181B18] hover:underline"
            >
              Browse Routes
            </button>
            <button
              type="button"
              onClick={() =>
                setCreateModalState({ open: true, mode: 'create', routeId: routes[0]?.id })
              }
              className="hover:text-[#181B18] hover:underline"
            >
              Start a Trip
            </button>
            <button
              type="button"
              onClick={() => setCreateModalState({ open: true, mode: 'join' })}
              className="hover:text-[#181B18] hover:underline"
            >
              Join with Code
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className="hover:text-[#181B18] hover:underline"
            >
              Admin Portal
            </button>
          </div>
        </div>
      </footer>

      <nav
        className="fixed right-0 bottom-0 left-0 z-40 grid grid-cols-6 border-t border-[#E4E3DC] bg-white/95 backdrop-blur-sm md:hidden"
        aria-label="Mobile navigation"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex min-h-[54px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${
                active ? 'text-[#0F5C4D]' : 'text-[#585E59]'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      <CreateTripModal
        open={createModalState.open}
        initialMode={createModalState.mode}
        routes={routes}
        layouts={layouts}
        defaultRouteId={createModalState.routeId}
        defaultDepartureId={createModalState.departureId}
        onClose={() => setCreateModalState((prev) => ({ ...prev, open: false }))}
        onCreate={handleCreateTrip}
        onJoinByCode={handleJoinByCode}
      />

      {activeTrip && activeRoute && activeLayout && (
        <BoardingPassModal
          open={boardingOpen}
          trip={activeTrip}
          route={activeRoute}
          layout={activeLayout}
          onClose={() => setBoardingOpen(false)}
          onToggleCheckIn={(pid, checkedIn, leg) =>
            guardTrip(async (tripId) => {
              const updated = await api.updatePassenger(
                tripId,
                pid,
                leg === 'return' ? { returnCheckedIn: checkedIn } : { boardingCheckedIn: checkedIn }
              );
              replaceTrip(updated);
              showToast('success', checkedIn ? 'Passenger checked in.' : 'Check-in cleared.');
            })
          }
        />
      )}

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
