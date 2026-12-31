import type {
  AddOnKey,
  AddOnOption,
  BusLayout,
  GroupTrip,
  Passenger,
  PassengerCostBreakdown,
  PickupStop,
  Route,
  SeatPreference,
  SeatPreferenceIssue,
  SharedExpenseSettlement,
  SharedExpensesSummary,
  TravelLeg,
  TripLedgerSummary,
} from './types.ts';

export const EXTRA_BAG_PRICE_USD = 12;

export const ADD_ON_OPTIONS: AddOnOption[] = [
  {
    key: 'extra_bag',
    label: 'Extra Luggage',
    description: 'One additional under-coach suitcase (up to 50 lb)',
    priceUsd: 12,
  },
  {
    key: 'priority_boarding',
    label: 'Priority Boarding',
    description: 'Board first to load bags and settle in early',
    priceUsd: 8,
  },
  {
    key: 'snack_box',
    label: 'Road Snack Box',
    description: 'Artisan trail mix, sparkling water, and pastry',
    priceUsd: 9,
  },
];

export const SEAT_PREFERENCE_OPTIONS: Array<{ key: SeatPreference; label: string }> = [
  { key: 'window', label: 'Window' },
  { key: 'aisle', label: 'Aisle' },
  { key: 'near_front', label: 'Near Front' },
  { key: 'motion_sensitive', label: 'Motion-Sensitive' },
];

export function getAddOnPrice(key: AddOnKey): number {
  const found = ADD_ON_OPTIONS.find((item) => item.key === key);
  return found ? found.priceUsd : 0;
}

export function getRouteBaseFare(route: Route, departureId: string): number {
  const dep = route.departures.find((d) => d.id === departureId);
  return Math.max(0, route.baseFareUsd + (dep?.baseFareAdjustment ?? 0));
}

export function getReturnLegFare(route: Route, trip: GroupTrip): number {
  if (!trip.returnLeg?.enabled) return 0;
  return getRouteBaseFare(route, trip.returnLeg.departureId);
}

export function computePassengerBreakdown(
  passenger: Passenger,
  unitFareUsd: number,
  returnFareUsd = 0
): PassengerCostBreakdown {
  const extraBagsCount = Math.max(0, passenger.baggageCount - 1);
  const baggageFeeUsd = extraBagsCount * EXTRA_BAG_PRICE_USD;
  const addOnsUsd = passenger.addOns.reduce((sum, key) => sum + getAddOnPrice(key), 0);
  const totalUsd = unitFareUsd + returnFareUsd + baggageFeeUsd + addOnsUsd;
  return {
    passengerId: passenger.id,
    baseFareUsd: unitFareUsd,
    returnFareUsd,
    extraBagsCount,
    baggageFeeUsd,
    addOnsUsd,
    totalUsd,
  };
}

export function computeTripLedgerSummary(trip: GroupTrip, route: Route): TripLedgerSummary {
  const unitFareUsd = getRouteBaseFare(route, trip.departureId);
  const returnFareUsd = getReturnLegFare(route, trip);
  const breakdowns: Record<string, PassengerCostBreakdown> = {};

  let totalTripUsd = 0;
  for (const p of trip.passengers) {
    const bd = computePassengerBreakdown(p, unitFareUsd, returnFareUsd);
    breakdowns[p.id] = bd;
    totalTripUsd += bd.totalUsd;
  }

  let collectedUsd = 0;
  let pendingUsd = 0;
  let overdueUsd = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let overdueCount = 0;

  if (trip.paymentMode === 'organizer_pays_all') {
    const paidSum = trip.payments
      .filter((r) => r.status === 'paid')
      .reduce((sum, r) => sum + r.amountUsd, 0);
    collectedUsd = Math.min(totalTripUsd, paidSum);
    const remaining = Math.max(0, totalTripUsd - collectedUsd);
    const hasOverdue = new Date(trip.seatHoldDeadline).getTime() < Date.now() && remaining > 0;
    if (hasOverdue) {
      overdueUsd = remaining;
      overdueCount = remaining > 0 ? 1 : 0;
    } else {
      pendingUsd = remaining;
      pendingCount = remaining > 0 ? 1 : 0;
    }
    paidCount =
      remaining === 0 && trip.passengers.length > 0
        ? trip.passengers.length
        : trip.passengers.filter((p) => p.rsvpStatus === 'paid').length;
  } else {
    for (const p of trip.passengers) {
      const bd = breakdowns[p.id];
      const payment = trip.payments.find((r) => r.passengerId === p.id);
      if (payment?.status === 'paid') {
        collectedUsd += bd.totalUsd;
        paidCount += 1;
      } else if (payment?.status === 'overdue') {
        overdueUsd += bd.totalUsd;
        overdueCount += 1;
      } else {
        pendingUsd += bd.totalUsd;
        pendingCount += 1;
      }
    }
  }

  const progressPercent =
    totalTripUsd > 0 ? Math.min(100, Math.round((collectedUsd / totalTripUsd) * 100)) : 0;

  return {
    totalTripUsd,
    collectedUsd,
    pendingUsd,
    overdueUsd,
    progressPercent,
    paidCount,
    pendingCount,
    overdueCount,
    breakdowns,
  };
}

export function computeSharedExpensesSummary(trip: GroupTrip): SharedExpensesSummary {
  const paidByPassenger: Record<string, number> = {};
  const shareByPassenger: Record<string, number> = {};
  const netByPassenger: Record<string, number> = {};
  const nameMap = new Map<string, string>();

  for (const p of trip.passengers) {
    paidByPassenger[p.id] = 0;
    shareByPassenger[p.id] = 0;
    netByPassenger[p.id] = 0;
    nameMap.set(p.id, p.name);
  }

  let totalSharedUsd = 0;
  for (const exp of trip.sharedExpenses ?? []) {
    const validSplit = exp.splitPassengerIds.filter((id) => nameMap.has(id));
    if (validSplit.length === 0) continue;
    totalSharedUsd += exp.amountUsd;
    if (nameMap.has(exp.paidByPassengerId)) {
      paidByPassenger[exp.paidByPassengerId] += exp.amountUsd;
    }
    const each = exp.amountUsd / validSplit.length;
    for (const pid of validSplit) {
      shareByPassenger[pid] += each;
    }
  }

  for (const p of trip.passengers) {
    const net = (paidByPassenger[p.id] ?? 0) - (shareByPassenger[p.id] ?? 0);
    netByPassenger[p.id] = Math.round(net * 100) / 100;
  }

  // Greedy minimal settlement plan
  const debtors: Array<{ id: string; amount: number }> = [];
  const creditors: Array<{ id: string; amount: number }> = [];
  for (const p of trip.passengers) {
    const net = netByPassenger[p.id] ?? 0;
    if (net < -0.01) debtors.push({ id: p.id, amount: Math.abs(net) });
    else if (net > 0.01) creditors.push({ id: p.id, amount: net });
  }
  debtors.sort((a, b) => b.amount - a.amount);
  creditors.sort((a, b) => b.amount - a.amount);

  const settlements: SharedExpenseSettlement[] = [];
  let di = 0;
  let ci = 0;
  while (di < debtors.length && ci < creditors.length) {
    const pay = Math.min(debtors[di].amount, creditors[ci].amount);
    if (pay >= 0.01) {
      settlements.push({
        fromPassengerId: debtors[di].id,
        fromName: nameMap.get(debtors[di].id) ?? 'Member',
        toPassengerId: creditors[ci].id,
        toName: nameMap.get(creditors[ci].id) ?? 'Member',
        amountUsd: Math.round(pay * 100) / 100,
      });
    }
    debtors[di].amount -= pay;
    creditors[ci].amount -= pay;
    if (debtors[di].amount < 0.01) di++;
    if (creditors[ci].amount < 0.01) ci++;
  }

  return {
    totalSharedUsd: Math.round(totalSharedUsd * 100) / 100,
    netByPassenger,
    paidByPassenger,
    shareByPassenger,
    settlements,
  };
}

export function getPassengerSeatForLeg(passenger: Passenger, leg: TravelLeg): string | null {
  return leg === 'return' ? passenger.returnSeatId : passenger.seatId;
}

export function evaluateSeatPreferenceIssues(
  trip: GroupTrip,
  layout: BusLayout,
  leg: TravelLeg = 'outbound'
): SeatPreferenceIssue[] {
  const seatDefMap = new Map(layout.seats.map((s) => [s.id, s]));
  const passengerMap = new Map(trip.passengers.map((p) => [p.id, p]));
  const issues: SeatPreferenceIssue[] = [];

  for (const p of trip.passengers) {
    const seatId = getPassengerSeatForLeg(p, leg);
    const def = seatId ? seatDefMap.get(seatId) : undefined;
    const prefs = p.seatPreferences ?? [];

    if (!def && (prefs.length > 0 || p.sitWithPassengerId)) {
      issues.push({
        passengerId: p.id,
        passengerName: p.name,
        seatId: null,
        issue: 'Unassigned seat with active seating preferences',
      });
      continue;
    }
    if (!def) continue;

    if (prefs.includes('window') && def.position !== 'window') {
      issues.push({
        passengerId: p.id,
        passengerName: p.name,
        seatId: def.id,
        issue: `Prefers window seat (currently ${def.position})`,
      });
    }
    if (prefs.includes('aisle') && def.position !== 'aisle') {
      issues.push({
        passengerId: p.id,
        passengerName: p.name,
        seatId: def.id,
        issue: `Prefers aisle seat (currently ${def.position})`,
      });
    }
    if (prefs.includes('near_front') && def.row > 3) {
      issues.push({
        passengerId: p.id,
        passengerName: p.name,
        seatId: def.id,
        issue: `Prefers near front (Rows 1–3; currently Row ${def.row})`,
      });
    }
    if (prefs.includes('motion_sensitive') && def.row > 3) {
      issues.push({
        passengerId: p.id,
        passengerName: p.name,
        seatId: def.id,
        issue: `Motion-sensitive — needs front rows (currently Row ${def.row})`,
      });
    }
    if (p.sitWithPassengerId) {
      const mate = passengerMap.get(p.sitWithPassengerId);
      const mateSeatId = mate ? getPassengerSeatForLeg(mate, leg) : null;
      const mateDef = mateSeatId ? seatDefMap.get(mateSeatId) : undefined;
      if (mate && mateDef && mateDef.row !== def.row) {
        issues.push({
          passengerId: p.id,
          passengerName: p.name,
          seatId: def.id,
          issue: `Wants to sit with ${mate.name} (Row ${def.row} vs Row ${mateDef.row})`,
        });
      }
    }
  }

  return issues;
}

export function formatCurrency(amount: number): string {
  return `$${amount.toFixed(Math.abs(amount % 1) < 0.005 ? 0 : 2)}`;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatStopTime(baseTime24: string, offsetMinutes: number): string {
  const [hh, mm] = baseTime24.split(':').map(Number);
  const total = hh * 60 + mm + offsetMinutes;
  const wrapped = ((total % 1440) + 1440) % 1440;
  const outH = Math.floor(wrapped / 60);
  const outM = wrapped % 60;
  const period = outH >= 12 ? 'PM' : 'AM';
  const hour12 = outH % 12 === 0 ? 12 : outH % 12;
  return `${hour12}:${String(outM).padStart(2, '0')} ${period}`;
}

export function formatPickupArrival(
  route: Route,
  departureId: string,
  stopId: string,
  extraDelayMinutes = 0
): {
  stop: PickupStop | undefined;
  timeLabel: string;
} {
  const dep = route.departures.find((d) => d.id === departureId) ?? route.departures[0];
  const stop = route.pickupStops.find((s) => s.id === stopId) ?? route.pickupStops[0];
  const timeLabel = dep && stop ? formatStopTime(dep.time, stop.minutesOffset + extraDelayMinutes) : '—';
  return { stop, timeLabel };
}

export function getArrivalTime(route: Route, departureId: string, extraDelayMinutes = 0): string {
  const dep = route.departures.find((d) => d.id === departureId) ?? route.departures[0];
  if (!dep) return '—';
  return formatStopTime(dep.time, route.durationMinutes + extraDelayMinutes);
}

export function formatDisplayDate(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatRelativeTimeAgo(iso: string): string {
  const diffMin = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `${diffH}h ago`;
  return `${Math.round(diffH / 24)}d ago`;
}

export function formatCountdown(iso: string): { label: string; expired: boolean } {
  const diffMs = new Date(iso).getTime() - Date.now();
  if (diffMs <= 0) {
    const overdueH = Math.max(1, Math.round(Math.abs(diffMs) / 3600000));
    return { label: `Expired ${overdueH}h ago`, expired: true };
  }
  const totalMin = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const mins = totalMin % 60;
  if (days > 0) return { label: `${days}d ${hours}h left`, expired: false };
  if (hours > 0) return { label: `${hours}h ${mins}m left`, expired: false };
  return { label: `${mins}m left`, expired: false };
}

export function getLayoutSeatMap(layout: BusLayout): Map<string, BusLayout['seats'][number]> {
  const map = new Map<string, BusLayout['seats'][number]>();
  for (const s of layout.seats) {
    map.set(s.id, s);
  }
  return map;
}

export function formatRsvpLabel(status: Passenger['rsvpStatus']): string {
  switch (status) {
    case 'invited':
      return 'Invited';
    case 'holding':
      return 'Holding Seat';
    case 'confirmed':
      return 'Confirmed';
    case 'paid':
      return 'Paid';
  }
}

export function formatPaymentStatusLabel(status: 'paid' | 'pending' | 'overdue'): string {
  switch (status) {
    case 'paid':
      return 'Paid';
    case 'pending':
      return 'Pending';
    case 'overdue':
      return 'Overdue';
  }
}

export function isSeatHoldExpired(passenger: Passenger, nowMs = Date.now()): boolean {
  if (passenger.rsvpStatus !== 'holding' || !passenger.seatId || !passenger.seatHoldExpiresAt) {
    return false;
  }
  return new Date(passenger.seatHoldExpiresAt).getTime() < nowMs;
}
