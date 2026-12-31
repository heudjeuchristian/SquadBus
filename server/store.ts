import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AdjacentSeatResult,
  AddOnKey,
  AdminOverviewPayload,
  AdminRegionSummary,
  BusLayout,
  CharterBookingStatus,
  Driver,
  FleetBus,
  GroupTrip,
  ItineraryItem,
  Passenger,
  PaymentMode,
  PaymentRecord,
  RebalanceResult,
  Route,
  Seat,
  SeatPreference,
  SeatSwapSuggestion,
  TravelLeg,
} from '../shared/types.ts';
import {
  computePassengerBreakdown,
  computeTripLedgerSummary,
  evaluateSeatPreferenceIssues,
  getPassengerSeatForLeg,
  getReturnLegFare,
  getRouteBaseFare,
  isSeatHoldExpired,
} from '../shared/pricing.ts';
import {
  buildSeedTrips,
  SEED_DRIVERS,
  SEED_FLEET_BUSES,
  SEED_LAYOUTS,
  SEED_ROUTES,
} from './seed.ts';

interface AdminAuthState {
  passwordHash: string;
  claimedAt: string;
}

interface StoreSchema {
  schemaVersion: number;
  routes: Route[];
  layouts: BusLayout[];
  trips: GroupTrip[];
  fleetBuses: FleetBus[];
  drivers: Driver[];
  adminAuth?: AdminAuthState | null;
}

const CURRENT_SCHEMA_VERSION = 3;
const DATA_DIR = path.resolve(process.env.DATA_DIR?.trim() || path.resolve(process.cwd(), 'data'));
const DB_PATH = path.resolve(DATA_DIR, 'squadbus-db.json');
const SHOULD_SEED_SAMPLE_TRIPS = process.env.SEED_SAMPLE_DATA !== 'false';

export class StoreError extends Error {
  statusCode: number;
  code: string;
  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function getStoreInfo(): { dataPath: string; tripCount: number; routeCount: number } {
  return {
    dataPath: DB_PATH,
    tripCount: state.trips.length,
    routeCount: state.routes.length,
  };
}

let state: StoreSchema = loadOrSeed();
let mutexChain: Promise<void> = Promise.resolve();

function loadOrSeed(): StoreSchema {
  try {
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StoreSchema>;
      if (
        Array.isArray(parsed.routes) &&
        Array.isArray(parsed.layouts) &&
        Array.isArray(parsed.trips)
      ) {
        // Non-destructive upgrade from v2 -> v3 preserving existing trips & routes
        if (parsed.schemaVersion !== CURRENT_SCHEMA_VERSION) {
          const backupPath = path.resolve(DATA_DIR, `squadbus-db.backup-${Date.now()}.json`);
          fs.copyFileSync(DB_PATH, backupPath);
        }
        const upgraded: StoreSchema = {
          schemaVersion: CURRENT_SCHEMA_VERSION,
          routes: parsed.routes,
          layouts: parsed.layouts,
          trips: parsed.trips,
          fleetBuses: Array.isArray(parsed.fleetBuses)
            ? parsed.fleetBuses
            : structuredClone(SEED_FLEET_BUSES),
          drivers: Array.isArray(parsed.drivers)
            ? parsed.drivers
            : structuredClone(SEED_DRIVERS),
          adminAuth: parsed.adminAuth ?? null,
        };
        // Attach default bookingStatus/tripDays if missing from legacy records
        for (const t of upgraded.trips) {
          if (!t.bookingStatus) t.bookingStatus = 'confirmed';
          if (!t.tripDays) {
            t.tripDays = computeTripDays(t.departureDate, t.returnLeg?.enabled ? t.returnLeg.departureDate : null);
          }
        }
        if (parsed.schemaVersion !== CURRENT_SCHEMA_VERSION) {
          persist(upgraded);
        }
        return upgraded;
      }
      const backupPath = path.resolve(DATA_DIR, `squadbus-db.backup-${Date.now()}.json`);
      fs.copyFileSync(DB_PATH, backupPath);
    }
  } catch (err) {
    console.error('[SquadBus Store] Failed to read existing database file; creating backup:', err);
    try {
      if (fs.existsSync(DB_PATH)) {
        const corruptPath = path.resolve(DATA_DIR, `squadbus-db.corrupt-${Date.now()}.json`);
        fs.copyFileSync(DB_PATH, corruptPath);
      }
    } catch {
      // Ignore backup write failures
    }
  }
  const fresh: StoreSchema = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    routes: structuredClone(SEED_ROUTES),
    layouts: structuredClone(SEED_LAYOUTS),
    trips: SHOULD_SEED_SAMPLE_TRIPS ? buildSeedTrips() : [],
    fleetBuses: structuredClone(SEED_FLEET_BUSES),
    drivers: structuredClone(SEED_DRIVERS),
    adminAuth: null,
  };
  persist(fresh);
  return fresh;
}

function persist(next: StoreSchema): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
}

/**
 * Serializes mutating operations so seat conflict checks and swaps execute atomically.
 */
export async function runAtomic<T>(fn: (db: StoreSchema) => T): Promise<T> {
  let release!: () => void;
  const previous = mutexChain;
  mutexChain = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    const result = fn(state);
    persist(state);
    return result;
  } finally {
    release();
  }
}

export function getSnapshot(): StoreSchema {
  return {
    schemaVersion: state.schemaVersion,
    routes: state.routes,
    layouts: state.layouts,
    trips: state.trips,
    fleetBuses: state.fleetBuses,
    drivers: state.drivers,
    adminAuth: state.adminAuth ?? null,
  };
}

export function computeTripDays(departureDate: string, returnDate?: string | null): number {
  if (!returnDate) return 1;
  const start = new Date(`${departureDate}T00:00:00Z`).getTime();
  const end = new Date(`${returnDate}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 1;
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

function getTripDateRange(trip: GroupTrip): { start: number; end: number } {
  const start = new Date(`${trip.departureDate}T00:00:00Z`).getTime();
  if (trip.returnLeg?.enabled && trip.returnLeg.departureDate) {
    const end = new Date(`${trip.returnLeg.departureDate}T00:00:00Z`).getTime();
    if (!Number.isNaN(end) && end >= start) return { start, end };
  }
  const daysSpan = Math.max(1, trip.tripDays ?? 1);
  return { start, end: start + (daysSpan - 1) * 86_400_000 };
}

function rangesOverlap(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  return a.start <= b.end && b.start <= a.end;
}

export function dispatchTripAssignment(
  db: StoreSchema,
  trip: GroupTrip,
  input: {
    assignedBusId?: string | null;
    assignedDriverId?: string | null;
    bookingStatus?: CharterBookingStatus;
    tripDays?: number;
  }
): GroupTrip {
  const targetRange = getTripDateRange(trip);

  if (input.assignedBusId !== undefined) {
    if (input.assignedBusId === null || input.assignedBusId === '') {
      trip.assignedBusId = null;
    } else {
      const bus = db.fleetBuses.find((b) => b.id === input.assignedBusId);
      if (!bus) throw new StoreError(404, 'BUS_NOT_FOUND', 'Fleet bus not found.');
      if (bus.status === 'retired') {
        throw new StoreError(400, 'BUS_RETIRED', `Bus ${bus.unitCode} is retired and cannot be dispatched.`);
      }
      if (bus.status === 'maintenance') {
        throw new StoreError(409, 'BUS_IN_MAINTENANCE', `Bus ${bus.unitCode} is currently in maintenance.`);
      }
      const conflict = db.trips.find(
        (other) =>
          other.id !== trip.id &&
          other.bookingStatus !== 'cancelled' &&
          other.bookingStatus !== 'completed' &&
          other.assignedBusId === bus.id &&
          rangesOverlap(targetRange, getTripDateRange(other))
      );
      if (conflict) {
        throw new StoreError(
          409,
          'BUS_CONFLICT',
          `Bus ${bus.unitCode} is already assigned to "${conflict.name}" on overlapping dates.`
        );
      }
      trip.assignedBusId = bus.id;
      trip.busNumber = bus.unitCode;
      trip.tripDayStatus.coachPlate = bus.plateNumber;
    }
  }

  if (input.assignedDriverId !== undefined) {
    if (input.assignedDriverId === null || input.assignedDriverId === '') {
      trip.assignedDriverId = null;
    } else {
      const driver = db.drivers.find((d) => d.id === input.assignedDriverId);
      if (!driver) throw new StoreError(404, 'DRIVER_NOT_FOUND', 'Driver not found.');
      if (driver.status === 'off_duty') {
        throw new StoreError(409, 'DRIVER_OFF_DUTY', `${driver.name} is currently marked off duty.`);
      }
      const conflict = db.trips.find(
        (other) =>
          other.id !== trip.id &&
          other.bookingStatus !== 'cancelled' &&
          other.bookingStatus !== 'completed' &&
          other.assignedDriverId === driver.id &&
          rangesOverlap(targetRange, getTripDateRange(other))
      );
      if (conflict) {
        throw new StoreError(
          409,
          'DRIVER_CONFLICT',
          `${driver.name} is already assigned to "${conflict.name}" on overlapping dates.`
        );
      }
      trip.assignedDriverId = driver.id;
      trip.tripDayStatus.driverName = driver.name;
      trip.tripDayStatus.driverPhone = driver.phone;
    }
  }

  if (input.bookingStatus !== undefined) {
    trip.bookingStatus = input.bookingStatus;
  }
  if (input.tripDays !== undefined) {
    trip.tripDays = Math.max(1, Math.min(60, input.tripDays));
  }

  trip.tripDayStatus.lastUpdatedAt = new Date().toISOString();
  trip.updatedAt = trip.tripDayStatus.lastUpdatedAt;
  return trip;
}

export function buildAdminOverview(db: StoreSchema): AdminOverviewPayload {
  let totalRevenueUsd = 0;
  let collectedRevenueUsd = 0;
  let pendingRevenueUsd = 0;
  let totalPassengers = 0;
  let totalCapacitySeats = 0;
  let pendingReviewCount = 0;

  const regionMap = new Map<string, AdminRegionSummary>();

  for (const trip of db.trips) {
    const route = db.routes.find((r) => r.id === trip.routeId);
    const layout = db.layouts.find((l) => l.id === trip.layoutId);
    if (trip.bookingStatus === 'pending_review') pendingReviewCount += 1;
    if (trip.bookingStatus === 'cancelled') continue;

    totalPassengers += trip.passengers.length;
    totalCapacitySeats += layout?.capacity ?? 0;

    let tripTotal = 0;
    let tripCollected = 0;
    let tripPending = 0;
    if (route) {
      const ledger = computeTripLedgerSummary(trip, route);
      tripTotal = ledger.totalTripUsd;
      tripCollected = ledger.collectedUsd;
      tripPending = ledger.pendingUsd + ledger.overdueUsd;
    }
    totalRevenueUsd += tripTotal;
    collectedRevenueUsd += tripCollected;
    pendingRevenueUsd += tripPending;

    const regionName = route?.region || 'Unassigned';
    const cur = regionMap.get(regionName) ?? {
      region: regionName,
      trips: 0,
      passengers: 0,
      collectedUsd: 0,
      totalUsd: 0,
    };
    cur.trips += 1;
    cur.passengers += trip.passengers.length;
    cur.collectedUsd += tripCollected;
    cur.totalUsd += tripTotal;
    regionMap.set(regionName, cur);
  }

  const activeTrips = db.trips.filter(
    (t) => t.bookingStatus !== 'cancelled' && t.bookingStatus !== 'completed'
  ).length;
  const fleetActive = db.fleetBuses.filter((b) => b.status === 'active').length;
  const fleetMaintenance = db.fleetBuses.filter((b) => b.status === 'maintenance').length;
  const driversAvailable = db.drivers.filter((d) => d.status === 'available').length;
  const utilizationPercent =
    totalCapacitySeats > 0 ? Math.round((totalPassengers / totalCapacitySeats) * 100) : 0;

  return {
    metrics: {
      totalTrips: db.trips.length,
      activeTrips,
      pendingReviewCount,
      totalPassengers,
      totalRevenueUsd: Math.round(totalRevenueUsd * 100) / 100,
      collectedRevenueUsd: Math.round(collectedRevenueUsd * 100) / 100,
      pendingRevenueUsd: Math.round(pendingRevenueUsd * 100) / 100,
      fleetTotal: db.fleetBuses.length,
      fleetActive,
      fleetMaintenance,
      driversTotal: db.drivers.length,
      driversAvailable,
      utilizationPercent,
    },
    regionSummaries: Array.from(regionMap.values()).sort((a, b) => b.totalUsd - a.totalUsd),
    routes: db.routes,
    layouts: db.layouts,
    trips: db.trips,
    fleetBuses: db.fleetBuses,
    drivers: db.drivers,
  };
}

export function findRoute(db: StoreSchema, routeId: string): Route {
  const route = db.routes.find((r) => r.id === routeId);
  if (!route) throw new StoreError(404, 'ROUTE_NOT_FOUND', `Route "${routeId}" not found.`);
  return route;
}

export function findLayout(db: StoreSchema, layoutId: string): BusLayout {
  const layout = db.layouts.find((l) => l.id === layoutId);
  if (!layout) throw new StoreError(404, 'LAYOUT_NOT_FOUND', `Bus layout "${layoutId}" not found.`);
  return layout;
}

export function findTrip(db: StoreSchema, tripId: string): GroupTrip {
  const trip = db.trips.find((t) => t.id === tripId);
  if (!trip) throw new StoreError(404, 'TRIP_NOT_FOUND', `Trip "${tripId}" not found.`);
  return trip;
}

export function syncPaymentRecord(db: StoreSchema, trip: GroupTrip, passenger: Passenger): void {
  const route = findRoute(db, trip.routeId);
  const unitFare = getRouteBaseFare(route, trip.departureId);
  const returnFare = getReturnLegFare(route, trip);
  const bd = computePassengerBreakdown(passenger, unitFare, returnFare);
  const existing = trip.payments.find(
    (r) => r.passengerId === passenger.id && r.coveredPassengerIds.length <= 1
  );
  if (existing) {
    existing.amountUsd = bd.totalUsd;
    existing.baseFareUsd = bd.baseFareUsd;
    existing.baggageFeeUsd = bd.baggageFeeUsd;
    existing.addOnsUsd = bd.addOnsUsd;
    if (passenger.rsvpStatus === 'paid' && existing.status !== 'paid') {
      existing.status = 'paid';
      existing.paidAt = existing.paidAt ?? new Date().toISOString();
      existing.receiptNumber = existing.receiptNumber ?? generateReceiptNumber();
      if (existing.methodLabel === 'Pending') existing.methodLabel = 'Card •••• 4242';
    }
  } else {
    const newRecord: PaymentRecord = {
      id: `pay-${crypto.randomUUID().slice(0, 8)}`,
      tripId: trip.id,
      passengerId: passenger.id,
      coveredPassengerIds: [passenger.id],
      amountUsd: bd.totalUsd,
      baseFareUsd: bd.baseFareUsd,
      baggageFeeUsd: bd.baggageFeeUsd,
      addOnsUsd: bd.addOnsUsd,
      status: passenger.rsvpStatus === 'paid' ? 'paid' : 'pending',
      methodLabel: passenger.rsvpStatus === 'paid' ? 'Card •••• 4242' : 'Pending',
      receiptNumber: passenger.rsvpStatus === 'paid' ? generateReceiptNumber() : null,
      paidAt: passenger.rsvpStatus === 'paid' ? new Date().toISOString() : null,
      dueDate: trip.seatHoldDeadline,
    };
    trip.payments.push(newRecord);
  }
}

export function generateInviteCode(existingCodes: Set<string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += chars[bytes[i] % chars.length];
    }
    if (!existingCodes.has(code)) return code;
  }
  return `SB${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export function generateReceiptNumber(): string {
  const num = crypto.randomInt(10000, 99999);
  return `SB-RCT-${num}`;
}

function getUnavailableForLeg(trip: GroupTrip, leg: TravelLeg): string[] {
  if (leg === 'return') {
    return trip.returnLeg?.unavailableSeatIds ?? [];
  }
  return trip.unavailableSeatIds;
}

function setPassengerSeatForLeg(passenger: Passenger, leg: TravelLeg, seatId: string | null): void {
  if (leg === 'return') passenger.returnSeatId = seatId;
  else passenger.seatId = seatId;
}

export function buildSeatsForTrip(
  trip: GroupTrip,
  layout: BusLayout,
  leg: TravelLeg = 'outbound'
): Seat[] {
  const nowMs = Date.now();
  const bySeat = new Map<string, Passenger>();
  for (const p of trip.passengers) {
    const sid = getPassengerSeatForLeg(p, leg);
    if (sid) bySeat.set(sid, p);
  }
  const unavailableSet = new Set(getUnavailableForLeg(trip, leg));

  return layout.seats.map((def) => {
    if (unavailableSet.has(def.id)) {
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
    const passenger = bySeat.get(def.id);
    if (passenger) {
      const status =
        passenger.rsvpStatus === 'confirmed' || passenger.rsvpStatus === 'paid'
          ? 'confirmed'
          : 'held';
      return {
        id: def.id,
        definition: def,
        status,
        passengerId: passenger.id,
        passengerName: passenger.name,
        isExpiredHold: leg === 'outbound' ? isSeatHoldExpired(passenger, nowMs) : false,
        holdExpiresAt: leg === 'outbound' ? passenger.seatHoldExpiresAt : null,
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

export function findAdjacentSeatBlock(
  trip: GroupTrip,
  layout: BusLayout,
  count: number,
  options: { preferFront?: boolean; ignorePassengerIds?: string[]; leg?: TravelLeg } = {}
): AdjacentSeatResult | null {
  if (count < 1) return null;
  const leg = options.leg ?? 'outbound';
  const ignoreSet = new Set(options.ignorePassengerIds ?? []);
  const unavailable = new Set(getUnavailableForLeg(trip, leg));
  const occupiedByOthers = new Set(
    trip.passengers
      .filter((p) => {
        const sid = getPassengerSeatForLeg(p, leg);
        return Boolean(sid) && !ignoreSet.has(p.id);
      })
      .map((p) => getPassengerSeatForLeg(p, leg) as string)
  );

  const isFree = (seatId: string) => !unavailable.has(seatId) && !occupiedByOthers.has(seatId);
  const rowOrder = Array.from({ length: layout.rows }, (_, i) => i + 1);

  const seatsByRow = new Map<number, typeof layout.seats>();
  for (const r of rowOrder) {
    seatsByRow.set(
      r,
      layout.seats.filter((s) => s.row === r).sort((a, b) => a.col - b.col)
    );
  }

  for (const r of rowOrder) {
    const rowSeats = seatsByRow.get(r) ?? [];
    for (let i = 0; i <= rowSeats.length - count; i++) {
      const slice = rowSeats.slice(i, i + count);
      const allFree = slice.every((s) => isFree(s.id));
      const strictlyContiguous = slice.every(
        (s, idx) => idx === 0 || s.col - slice[idx - 1].col === 1
      );
      if (allFree && strictlyContiguous) {
        return {
          seatIds: slice.map((s) => s.id),
          strategy: 'same_row',
          explanation: `Found ${count} seats side-by-side in Row ${r} (${slice.map((s) => s.id).join(', ')}).`,
          averageRow: r,
        };
      }
    }
  }

  for (const r of rowOrder) {
    const freeInRow = (seatsByRow.get(r) ?? []).filter((s) => isFree(s.id));
    if (freeInRow.length >= count) {
      let bestSlice = freeInRow.slice(0, count);
      let bestSpan = bestSlice[bestSlice.length - 1].col - bestSlice[0].col;
      for (let i = 1; i <= freeInRow.length - count; i++) {
        const candidate = freeInRow.slice(i, i + count);
        const span = candidate[candidate.length - 1].col - candidate[0].col;
        if (span < bestSpan) {
          bestSpan = span;
          bestSlice = candidate;
        }
      }
      return {
        seatIds: bestSlice.map((s) => s.id),
        strategy: 'across_aisle',
        explanation: `Found ${count} seats together in Row ${r} across the aisle (${bestSlice.map((s) => s.id).join(', ')}).`,
        averageRow: r,
      };
    }
  }

  const freeAll = layout.seats
    .filter((s) => isFree(s.id))
    .sort((a, b) => a.row - b.row || a.col - b.col);

  if (freeAll.length < count) return null;

  let bestCluster = freeAll.slice(0, count);
  let bestScore = Infinity;

  for (let i = 0; i <= freeAll.length - count; i++) {
    const candidate = freeAll.slice(i, i + count);
    const minRow = candidate[0].row;
    const maxRow = candidate[candidate.length - 1].row;
    const avgRow = candidate.reduce((sum, s) => sum + s.row, 0) / count;
    const rowSpread = maxRow - minRow;
    const score = rowSpread * 10 + (options.preferFront ? avgRow * 0.8 : avgRow * 0.15);
    if (score < bestScore) {
      bestScore = score;
      bestCluster = candidate;
    }
  }

  const avgRow = bestCluster.reduce((sum, s) => sum + s.row, 0) / count;
  const rowsUsed = Array.from(new Set(bestCluster.map((s) => s.row))).sort((a, b) => a - b);

  return {
    seatIds: bestCluster.map((s) => s.id),
    strategy: 'adjacent_rows',
    explanation: `No single row had ${count} open seats, so grouped nearby across Rows ${rowsUsed.join(' & ')} (${bestCluster.map((s) => s.id).join(', ')}).`,
    averageRow: Math.round(avgRow * 10) / 10,
  };
}

export function assignSeatAtomic(
  db: StoreSchema,
  trip: GroupTrip,
  passengerId: string,
  seatId: string,
  holdHours = 24,
  leg: TravelLeg = 'outbound'
): GroupTrip {
  const layout = findLayout(db, trip.layoutId);
  if (leg === 'return' && !trip.returnLeg?.enabled) {
    throw new StoreError(400, 'RETURN_NOT_ENABLED', 'Return leg is not enabled on this trip.');
  }
  const validSeat = layout.seats.some((s) => s.id === seatId);
  if (!validSeat) {
    throw new StoreError(400, 'INVALID_SEAT', `Seat "${seatId}" does not exist on this bus layout.`);
  }
  const passenger = trip.passengers.find((p) => p.id === passengerId);
  if (!passenger) {
    throw new StoreError(404, 'PASSENGER_NOT_FOUND', `Passenger "${passengerId}" not found.`);
  }
  if (getUnavailableForLeg(trip, leg).includes(seatId)) {
    throw new StoreError(
      409,
      'SEAT_UNAVAILABLE',
      `Seat ${seatId} is already reserved by another traveler on the ${leg} bus.`
    );
  }
  const conflicting = trip.passengers.find(
    (p) => p.id !== passengerId && getPassengerSeatForLeg(p, leg) === seatId
  );
  if (conflicting) {
    throw new StoreError(
      409,
      'SEAT_CONFLICT',
      `Seat ${seatId} is already assigned to ${conflicting.name} on the ${leg} leg. Choose an open seat or use Swap Seats.`
    );
  }

  setPassengerSeatForLeg(passenger, leg, seatId);
  if (leg === 'outbound') {
    if (passenger.rsvpStatus === 'invited') {
      passenger.rsvpStatus = 'holding';
      passenger.seatHoldExpiresAt = new Date(Date.now() + holdHours * 3600 * 1000).toISOString();
    } else if (passenger.rsvpStatus === 'holding') {
      passenger.seatHoldExpiresAt = new Date(Date.now() + holdHours * 3600 * 1000).toISOString();
    }
  }
  trip.updatedAt = new Date().toISOString();
  return trip;
}

export function applySeatSwapSuggestions(
  db: StoreSchema,
  trip: GroupTrip,
  swaps: SeatSwapSuggestion[],
  leg: TravelLeg = 'outbound'
): GroupTrip {
  const layout = findLayout(db, trip.layoutId);
  const validSeats = new Set(layout.seats.map((s) => s.id));
  const unavailable = new Set(getUnavailableForLeg(trip, leg));

  const nextSeatByPassenger = new Map<string, string | null>();
  for (const p of trip.passengers) {
    nextSeatByPassenger.set(p.id, getPassengerSeatForLeg(p, leg));
  }

  for (const swap of swaps) {
    if (!validSeats.has(swap.toSeatId)) {
      throw new StoreError(400, 'INVALID_SEAT', `Target seat "${swap.toSeatId}" is invalid for this bus.`);
    }
    if (unavailable.has(swap.toSeatId)) {
      throw new StoreError(409, 'SEAT_UNAVAILABLE', `Seat ${swap.toSeatId} is occupied by another traveler.`);
    }
    const targetPassenger = trip.passengers.find((p) => p.id === swap.passengerId);
    if (!targetPassenger) {
      throw new StoreError(404, 'PASSENGER_NOT_FOUND', `Passenger "${swap.passengerName}" not found.`);
    }
    nextSeatByPassenger.set(targetPassenger.id, swap.toSeatId);
  }

  const seenSeats = new Map<string, string>();
  for (const p of trip.passengers) {
    const seat = nextSeatByPassenger.get(p.id);
    if (!seat) continue;
    const owner = seenSeats.get(seat);
    if (owner) {
      throw new StoreError(
        409,
        'SEAT_CONFLICT',
        `Cannot apply proposal: seat ${seat} would be double-booked by ${owner} and ${p.name}.`
      );
    }
    seenSeats.set(seat, p.name);
  }

  for (const p of trip.passengers) {
    const current = getPassengerSeatForLeg(p, leg);
    const nextSeat = nextSeatByPassenger.get(p.id) ?? null;
    if (nextSeat !== current) {
      setPassengerSeatForLeg(p, leg, nextSeat);
      if (leg === 'outbound' && nextSeat && p.rsvpStatus === 'invited') {
        p.rsvpStatus = 'holding';
        p.seatHoldExpiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      }
    }
  }
  trip.updatedAt = new Date().toISOString();
  return trip;
}

/**
 * Rebalances seats to better satisfy window/aisle/front/motion-sensitive preferences
 * and sit-with requests without double-booking.
 */
export function rebalanceSeatsByPreferences(
  db: StoreSchema,
  trip: GroupTrip,
  leg: TravelLeg = 'outbound',
  includePaid = false
): RebalanceResult {
  const layout = findLayout(db, trip.layoutId);
  if (leg === 'return' && !trip.returnLeg?.enabled) {
    throw new StoreError(400, 'RETURN_NOT_ENABLED', 'Return leg is not enabled on this trip.');
  }

  const unavailable = new Set(getUnavailableForLeg(trip, leg));
  const eligibleSeats = layout.seats.filter((s) => !unavailable.has(s.id));

  const lockedPassengers = includePaid
    ? []
    : trip.passengers.filter((p) => p.rsvpStatus === 'paid' && Boolean(getPassengerSeatForLeg(p, leg)));
  const lockedSeatIds = new Set(lockedPassengers.map((p) => getPassengerSeatForLeg(p, leg) as string));

  const movable = trip.passengers.filter((p) => !lockedPassengers.includes(p));
  const openSeats = eligibleSeats.filter((s) => !lockedSeatIds.has(s.id));

  // Prioritize passengers with strongest constraints (motion sensitive, sit-with, near front)
  const prioritized = [...movable].sort((a, b) => {
    const scorePriority = (p: Passenger) =>
      (p.seatPreferences?.includes('motion_sensitive') ? 10 : 0) +
      (p.sitWithPassengerId ? 8 : 0) +
      (p.seatPreferences?.includes('near_front') ? 5 : 0) +
      (p.seatPreferences?.length ?? 0);
    return scorePriority(b) - scorePriority(a);
  });

  const assignedMap = new Map<string, string>();
  for (const lp of lockedPassengers) {
    assignedMap.set(lp.id, getPassengerSeatForLeg(lp, leg) as string);
  }
  const takenSeats = new Set(lockedSeatIds);
  const seatDefMap = new Map(layout.seats.map((s) => [s.id, s]));

  const scoreSeat = (p: Passenger, seat: BusLayout['seats'][number]): number => {
    let score = 0;
    const prefs = p.seatPreferences ?? [];
    if (prefs.includes('window') && seat.position === 'window') score += 30;
    if (prefs.includes('window') && seat.position !== 'window') score -= 12;
    if (prefs.includes('aisle') && seat.position === 'aisle') score += 30;
    if (prefs.includes('aisle') && seat.position !== 'aisle') score -= 12;
    if (prefs.includes('near_front')) {
      score += seat.row <= 3 ? 28 - seat.row * 2 : -15;
    }
    if (prefs.includes('motion_sensitive')) {
      score += seat.row <= 3 ? 40 - seat.row * 3 : -25;
    }
    if (p.sitWithPassengerId) {
      const mateSeatId = assignedMap.get(p.sitWithPassengerId);
      const mateDef = mateSeatId ? seatDefMap.get(mateSeatId) : undefined;
      if (mateDef) {
        if (mateDef.row === seat.row) {
          score += Math.abs(mateDef.col - seat.col) === 1 ? 65 : 42;
        } else {
          score -= Math.abs(mateDef.row - seat.row) * 8;
        }
      }
    }
    // Gentle tie-break favoring keeping existing seat when scores tie
    if (getPassengerSeatForLeg(p, leg) === seat.id) score += 2;
    score -= seat.row * 0.1;
    return score;
  };

  const moves: SeatSwapSuggestion[] = [];
  for (const p of prioritized) {
    const candidates = openSeats.filter((s) => !takenSeats.has(s.id));
    if (candidates.length === 0) break;
    let bestSeat = candidates[0];
    let bestScore = scoreSeat(p, bestSeat);
    for (let i = 1; i < candidates.length; i++) {
      const sc = scoreSeat(p, candidates[i]);
      if (sc > bestScore) {
        bestScore = sc;
        bestSeat = candidates[i];
      }
    }
    const prevSeat = getPassengerSeatForLeg(p, leg);
    takenSeats.add(bestSeat.id);
    assignedMap.set(p.id, bestSeat.id);
    if (prevSeat !== bestSeat.id) {
      setPassengerSeatForLeg(p, leg, bestSeat.id);
      if (leg === 'outbound' && p.rsvpStatus === 'invited') {
        p.rsvpStatus = 'holding';
        p.seatHoldExpiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
      }
      const prefLabel =
        p.seatPreferences && p.seatPreferences.length > 0
          ? p.seatPreferences.map((k) => k.replace('_', ' ')).join(', ')
          : p.sitWithPassengerId
            ? 'sit-with request'
            : 'balanced grouping';
      moves.push({
        passengerId: p.id,
        passengerName: p.name,
        fromSeatId: prevSeat,
        toSeatId: bestSeat.id,
        reason: `Matched ${prefLabel}`,
      });
    }
  }

  trip.updatedAt = new Date().toISOString();
  const remainingIssues = evaluateSeatPreferenceIssues(trip, layout, leg);
  return {
    movedCount: moves.length,
    moves,
    remainingIssues,
    trip,
  };
}

export function createNewTrip(
  db: StoreSchema,
  input: {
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
    organizerNote?: string;
    initialAddOns?: AddOnKey[];
    includeReturn?: boolean;
    returnDepartureId?: string;
    returnDepartureDate?: string;
  }
): GroupTrip {
  const route = findRoute(db, input.routeId);
  const departure = route.departures.find((d) => d.id === input.departureId) ?? route.departures[0];
  const layout = findLayout(db, route.layoutId);
  const existingCodes = new Set(db.trips.map((t) => t.inviteCode));
  const nowIso = new Date().toISOString();
  const holdDeadline = new Date(Date.now() + input.seatHoldHours * 3600 * 1000).toISOString();
  const validStop = route.pickupStops.find((s) => s.id === input.pickupStopId) ?? route.pickupStops[0];

  const sampleUnavailable =
    layout.id === 'minibus-18'
      ? ['6C']
      : layout.id === 'coach-32'
        ? ['8C', '8D']
        : ['12C', '12D', '11A'];

  const firstOpenSeat =
    !sampleUnavailable.includes('1B') && layout.seats.some((s) => s.id === '1B')
      ? '1B'
      : layout.seats.find((s) => !sampleUnavailable.includes(s.id))?.id ?? null;

  const organizer: Passenger = {
    id: `p-${crypto.randomUUID().slice(0, 8)}`,
    name: input.organizerName,
    email: input.organizerEmail,
    phone: input.organizerPhone,
    isOrganizer: true,
    pickupStopId: validStop.id,
    seatId: firstOpenSeat,
    returnSeatId: input.includeReturn ? firstOpenSeat : null,
    seatHoldExpiresAt: holdDeadline,
    baggageCount: 1,
    addOns: input.initialAddOns ?? [],
    dietaryNotes: '',
    accessibilityNotes: '',
    seatPreferences: [],
    sitWithPassengerId: null,
    rsvpStatus: 'holding',
    boardingCheckedIn: false,
    returnCheckedIn: false,
    joinedAt: nowIso,
    partyTag: 'Organizer',
    lastNudgedAt: null,
  };

  const returnDep = input.includeReturn
    ? route.departures.find((d) => d.id === input.returnDepartureId) ??
      route.departures[route.departures.length - 1]
    : null;

  const trip: GroupTrip = {
    id: `trip-${crypto.randomUUID().slice(0, 8)}`,
    inviteCode: generateInviteCode(existingCodes),
    name: input.name,
    occasion: input.occasion || 'Group Trip',
    routeId: route.id,
    departureId: departure.id,
    departureDate: input.departureDate,
    busNumber: departure.busNumber,
    layoutId: route.layoutId,
    seatHoldDeadline: holdDeadline,
    paymentMode: input.paymentMode,
    organizerNote: input.organizerNote ?? '',
    createdAt: nowIso,
    updatedAt: nowIso,
    unavailableSeatIds: sampleUnavailable,
    returnLeg:
      input.includeReturn && returnDep
        ? {
            enabled: true,
            departureId: returnDep.id,
            departureDate:
              input.returnDepartureDate ||
              new Date(new Date(input.departureDate).getTime() + 2 * 86400000)
                .toISOString()
                .slice(0, 10),
            busNumber: `${returnDep.busNumber}R`,
            unavailableSeatIds: [...sampleUnavailable],
          }
        : null,
    passengers: [organizer],
    payments: [],
    itinerary: [],
    polls: [],
    packingItems: [],
    sharedExpenses: [],
    reminders: [],
    bookingStatus: 'pending_review',
    assignedBusId: null,
    assignedDriverId: null,
    tripDays: computeTripDays(
      input.departureDate,
      input.includeReturn && returnDep
        ? input.returnDepartureDate ||
            new Date(new Date(input.departureDate).getTime() + 2 * 86400000)
              .toISOString()
              .slice(0, 10)
        : null
    ),
    tripDayStatus: {
      phase: 'upcoming',
      currentStopId: route.pickupStops[0]?.id ?? null,
      delayMinutes: 0,
      driverName: 'Assigned 48h prior',
      driverPhone: '—',
      coachPlate: 'TBD',
      lastUpdatedAt: nowIso,
      alerts: [],
    },
  };

  syncPaymentRecord(db, trip, organizer);
  db.trips.unshift(trip);
  return trip;
}

export function mergeItineraryItems(trip: GroupTrip, items: ItineraryItem[]): GroupTrip {
  for (const item of items) {
    const exists = trip.itinerary.some((i) => i.title === item.title && i.time === item.time);
    if (!exists) {
      trip.itinerary.push({
        id: item.id || `it-${crypto.randomUUID().slice(0, 8)}`,
        time: item.time,
        title: item.title,
        location: item.location,
        notes: item.notes,
        category: item.category ?? 'activity',
      });
    }
  }
  trip.updatedAt = new Date().toISOString();
  return trip;
}
