import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import {
  ADD_ON_OPTIONS,
  computeTripLedgerSummary,
  formatPickupArrival,
  isSeatHoldExpired,
} from './shared/pricing.ts';
import type {
  AddOnKey,
  BusLayoutId,
  CharterBookingStatus,
  Passenger,
  SeatPreference,
  TravelLeg,
} from './shared/types.ts';
import {
  applySeatSwapSuggestions,
  assignSeatAtomic,
  buildAdminOverview,
  buildSeatsForTrip,
  computeTripDays,
  createNewTrip,
  dispatchTripAssignment,
  findAdjacentSeatBlock,
  findLayout,
  findRoute,
  findTrip,
  generateReceiptNumber,
  getSnapshot,
  getStoreInfo,
  mergeItineraryItems,
  rebalanceSeatsByPreferences,
  runAtomic,
  StoreError,
  syncPaymentRecord,
} from './server/store.ts';
import {
  extractBearerToken,
  getAdminAuthSource,
  hashPassword,
  issueAdminToken,
  verifyAdminPasscode,
  verifyAdminToken,
} from './server/adminAuth.ts';
import { generateTripAssistantProposal } from './server/assistant.ts';

const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

const addOnKeySchema = z.enum(['extra_bag', 'priority_boarding', 'snack_box']);
const rsvpSchema = z.enum(['invited', 'holding', 'confirmed', 'paid']);
const paymentModeSchema = z.enum(['organizer_pays_all', 'individual']);
const travelLegSchema = z.enum(['outbound', 'return']);
const seatPrefSchema = z.enum(['window', 'aisle', 'near_front', 'motion_sensitive']);
const packingCategorySchema = z.enum(['gear', 'food', 'safety', 'essentials']);
const expenseCategorySchema = z.enum(['lodging', 'food', 'tickets', 'supplies', 'other']);
const tripPhaseSchema = z.enum(['upcoming', 'boarding', 'en_route', 'arrived']);

const createTripSchema = z.object({
  name: z.string().trim().min(2).max(80),
  occasion: z.string().trim().max(50).optional().default('Group Trip'),
  routeId: z.string().min(1),
  departureId: z.string().min(1),
  departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  organizerName: z.string().trim().min(2).max(60),
  organizerEmail: z.string().trim().email(),
  organizerPhone: z.string().trim().max(30).optional().default(''),
  pickupStopId: z.string().min(1),
  paymentMode: paymentModeSchema.optional().default('individual'),
  seatHoldHours: z.number().int().min(1).max(336).optional().default(48),
  organizerNote: z.string().trim().max(500).optional().default(''),
  initialAddOns: z.array(addOnKeySchema).optional().default([]),
  includeReturn: z.boolean().optional().default(false),
  returnDepartureId: z.string().optional(),
  returnDepartureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const updateTripSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  occasion: z.string().trim().max(50).optional(),
  departureId: z.string().min(1).optional(),
  seatHoldDeadline: z.string().datetime().optional(),
  paymentMode: paymentModeSchema.optional(),
  organizerNote: z.string().trim().max(500).optional(),
  returnLeg: z
    .object({
      enabled: z.boolean(),
      departureId: z.string().min(1),
      departureDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    })
    .nullable()
    .optional(),
});

const addPassengerSchema = z.object({
  name: z.string().trim().min(2).max(60),
  email: z.string().trim().email(),
  phone: z.string().trim().max(30).optional().default(''),
  pickupStopId: z.string().min(1),
  baggageCount: z.number().int().min(0).max(5).optional().default(1),
  addOns: z.array(addOnKeySchema).optional().default([]),
  dietaryNotes: z.string().trim().max(200).optional().default(''),
  accessibilityNotes: z.string().trim().max(200).optional().default(''),
  seatPreferences: z.array(seatPrefSchema).optional().default([]),
  sitWithPassengerId: z.string().nullable().optional(),
  rsvpStatus: rsvpSchema.optional().default('invited'),
  partyTag: z.string().trim().max(40).optional(),
  seatId: z.string().nullable().optional(),
});

const updatePassengerSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  email: z.string().trim().email().optional(),
  phone: z.string().trim().max(30).optional(),
  pickupStopId: z.string().min(1).optional(),
  baggageCount: z.number().int().min(0).max(5).optional(),
  addOns: z.array(addOnKeySchema).optional(),
  dietaryNotes: z.string().trim().max(200).optional(),
  accessibilityNotes: z.string().trim().max(200).optional(),
  seatPreferences: z.array(seatPrefSchema).optional(),
  sitWithPassengerId: z.string().nullable().optional(),
  rsvpStatus: rsvpSchema.optional(),
  boardingCheckedIn: z.boolean().optional(),
  returnCheckedIn: z.boolean().optional(),
  partyTag: z.string().trim().max(40).optional(),
});

const assignSeatSchema = z.object({
  passengerId: z.string().min(1),
  seatId: z.string().trim().min(1).max(6),
  holdHours: z.number().int().min(1).max(168).optional().default(24),
  leg: travelLegSchema.optional().default('outbound'),
});

const releaseSeatSchema = z.object({
  passengerId: z.string().min(1),
  leg: travelLegSchema.optional().default('outbound'),
});

const swapSeatsSchema = z.object({
  leg: travelLegSchema.optional().default('outbound'),
  passengerAId: z.string().min(1).optional(),
  passengerBId: z.string().min(1).optional(),
  swaps: z
    .array(
      z.object({
        passengerId: z.string().min(1),
        passengerName: z.string().min(1),
        fromSeatId: z.string().nullable().optional(),
        toSeatId: z.string().min(1).max(6),
        reason: z.string().optional().default('Seat swap'),
      })
    )
    .optional(),
});

const findAdjacentSchema = z.object({
  count: z.number().int().min(1).max(10),
  preferFront: z.boolean().optional().default(true),
  leg: travelLegSchema.optional().default('outbound'),
  holdForPassengerIds: z.array(z.string()).optional(),
});

const rebalanceSchema = z.object({
  leg: travelLegSchema.optional().default('outbound'),
  includePaid: z.boolean().optional().default(false),
});

const extendHoldSchema = z.object({
  passengerId: z.string().min(1),
  hours: z.number().int().min(1).max(168).optional().default(24),
});

const paySchema = z.object({
  mode: z.enum(['passenger', 'all_remaining']),
  passengerId: z.string().optional(),
  methodLabel: z.string().trim().min(2).max(40).optional().default('Visa •••• 4242'),
});

const markPaymentSchema = z.object({
  passengerId: z.string().min(1),
  status: z.enum(['pending', 'overdue']),
});

const itineraryApplySchema = z.object({
  items: z.array(
    z.object({
      id: z.string().optional(),
      time: z.string().min(1).max(40),
      title: z.string().min(1).max(100),
      location: z.string().max(100).optional().default(''),
      notes: z.string().max(260).optional().default(''),
      category: z.enum(['travel', 'food', 'activity', 'lodging']).optional(),
    })
  ),
});

const createPollSchema = z.object({
  question: z.string().trim().min(3).max(120),
  kind: z.enum(['departure', 'pickup', 'custom']).optional().default('custom'),
  options: z
    .array(
      z.object({
        label: z.string().trim().min(1).max(80),
        sublabel: z.string().trim().max(100).optional(),
        linkedDepartureId: z.string().optional(),
        linkedStopId: z.string().optional(),
      })
    )
    .min(2)
    .max(6),
});

const votePollSchema = z.object({
  optionId: z.string().min(1),
  voterName: z.string().trim().min(1).max(60),
});

const closePollSchema = z.object({
  applyWinner: z.boolean().optional().default(false),
});

const createPackingItemSchema = z.object({
  label: z.string().trim().min(2).max(80),
  category: packingCategorySchema.optional().default('essentials'),
  quantity: z.number().int().min(1).max(99).optional().default(1),
  assigneePassengerId: z.string().nullable().optional(),
  notes: z.string().trim().max(160).optional(),
});

const updatePackingItemSchema = z.object({
  packed: z.boolean().optional(),
  assigneePassengerId: z.string().nullable().optional(),
  quantity: z.number().int().min(1).max(99).optional(),
});

const createExpenseSchema = z.object({
  title: z.string().trim().min(2).max(80),
  category: expenseCategorySchema.optional().default('other'),
  paidByPassengerId: z.string().min(1),
  amountUsd: z.number().positive().max(50000),
  splitPassengerIds: z.array(z.string().min(1)).min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z.string().trim().max(200).optional(),
});

const createReminderSchema = z.object({
  recipientPassengerIds: z.array(z.string()).default([]),
  recipientNames: z.array(z.string()).min(1),
  channel: z.enum(['email', 'sms', 'copy']).optional().default('email'),
  subject: z.string().trim().min(2).max(120),
  message: z.string().trim().min(2).max(1500),
});

const updateTripDaySchema = z.object({
  phase: tripPhaseSchema.optional(),
  currentStopId: z.string().nullable().optional(),
  delayMinutes: z.number().int().min(0).max(240).optional(),
  driverName: z.string().trim().max(60).optional(),
  driverPhone: z.string().trim().max(30).optional(),
  coachPlate: z.string().trim().max(20).optional(),
});

const createTripAlertSchema = z.object({
  message: z.string().trim().min(2).max(240),
  stopId: z.string().nullable().optional(),
  author: z.string().trim().max(60).optional().default('Organizer'),
});

const assistantRequestSchema = z.object({
  tripId: z.string().min(1),
  prompt: z.string().trim().min(2).max(600),
});

const busLayoutIdSchema = z.enum(['minibus-18', 'coach-32', 'luxury-48']);
const busStatusSchema = z.enum(['active', 'maintenance', 'retired']);
const driverStatusSchema = z.enum(['available', 'assigned', 'off_duty']);
const bookingStatusSchema = z.enum(['pending_review', 'confirmed', 'dispatched', 'completed', 'cancelled']);

const adminSetupSchema = z.object({
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

const adminLoginSchema = z.object({
  password: z.string().min(1, 'Enter your admin passcode.').max(128),
});

const fleetBusCreateSchema = z.object({
  unitCode: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(80),
  layoutId: busLayoutIdSchema,
  plateNumber: z.string().trim().min(2).max(20),
  homeHub: z.string().trim().min(2).max(60),
  region: z.string().trim().min(2).max(40),
  status: busStatusSchema.optional().default('active'),
  mileage: z.number().int().min(0).max(2_000_000).optional().default(0),
  dailyCharterRateUsd: z.number().positive().max(50_000),
  amenities: z.array(z.string().trim().min(1).max(40)).optional().default(['Wi-Fi', 'Power outlets']),
  notes: z.string().trim().max(300).optional(),
});

const fleetBusUpdateSchema = fleetBusCreateSchema.partial();

const driverCreateSchema = z.object({
  name: z.string().trim().min(2).max(60),
  email: z.string().trim().email(),
  phone: z.string().trim().min(4).max(30),
  licenseNumber: z.string().trim().min(3).max(30),
  homeHub: z.string().trim().min(2).max(60),
  region: z.string().trim().min(2).max(40),
  status: driverStatusSchema.optional().default('available'),
  rating: z.number().min(1).max(5).optional().default(5),
  notes: z.string().trim().max(300).optional(),
});

const driverUpdateSchema = driverCreateSchema.partial();

const dispatchSchema = z.object({
  assignedBusId: z.string().nullable().optional(),
  assignedDriverId: z.string().nullable().optional(),
  bookingStatus: bookingStatusSchema.optional(),
  tripDays: z.number().int().min(1).max(60).optional(),
});

const routeCreateSchema = z.object({
  origin: z.string().trim().min(2).max(50),
  destination: z.string().trim().min(2).max(50),
  title: z.string().trim().min(3).max(80),
  subtitle: z.string().trim().max(140).optional().default('Group charter & multi-day touring route'),
  region: z.string().trim().min(2).max(40),
  durationMinutes: z.number().int().min(30).max(2880),
  distanceMiles: z.number().int().min(10).max(5000),
  baseFareUsd: z.number().positive().max(5000),
  layoutId: busLayoutIdSchema,
  pickupStopName: z.string().trim().min(2).max(80),
  pickupStopAddress: z.string().trim().min(2).max(120),
  departureTime: z.string().trim().min(3).max(20).optional().default('08:00 AM'),
  departureLabel: z.string().trim().min(3).max(40).optional().default('8:00 AM Express'),
  busNumber: z.string().trim().min(2).max(20).optional().default('SB-601'),
});

const routeUpdateSchema = z.object({
  title: z.string().trim().min(3).max(80).optional(),
  subtitle: z.string().trim().max(140).optional(),
  region: z.string().trim().min(2).max(40).optional(),
  durationMinutes: z.number().int().min(30).max(2880).optional(),
  distanceMiles: z.number().int().min(10).max(5000).optional(),
  baseFareUsd: z.number().positive().max(5000).optional(),
  layoutId: busLayoutIdSchema.optional(),
});

/**
 * Neutralizes CSV formula injection and properly quotes values.
 */
function csvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  const escaped = neutralized.replaceAll('"', '""');
  return `"${escaped}"`;
}

function createRateLimiter(windowMs: number, maxRequests: number): express.RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now >= entry.resetAt) hits.delete(key);
    }
  }, windowMs);
  cleanupTimer.unref();

  return (req, res, next) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const existing = hits.get(key);
    if (!existing || now >= existing.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    existing.count += 1;
    if (existing.count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    next();
  };
}

function handleError(res: express.Response, err: unknown): void {
  if (err instanceof StoreError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({
      error: err.issues[0]?.message || 'Invalid request data.',
      code: 'VALIDATION_ERROR',
      issues: err.issues,
    });
    return;
  }
  const withStatus = err as { statusCode?: number; status?: number; message?: string };
  const status = withStatus?.statusCode ?? withStatus?.status ?? 500;
  if (status >= 500) {
    console.error('[SquadBus Server Error]', err);
  }
  const safeMessage =
    isProduction && status >= 500
      ? 'Unexpected server error. Please try again.'
      : withStatus?.message || 'Unexpected server error.';
  res.status(status >= 400 && status < 600 ? status : 500).json({ error: safeMessage });
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (omits X-Frame-Options so iframe embedding remains supported)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  const generalApiLimiter = createRateLimiter(60_000, 180);
  const assistantLimiter = createRateLimiter(60_000, 20);
  app.use('/api', generalApiLimiter);

  app.get('/api/health', (_req, res) => {
    const info = getStoreInfo();
    const geminiConfigured = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    res.json({
      ok: true,
      environment: isProduction ? 'production' : 'development',
      uptimeSeconds: Math.floor(process.uptime()),
      trips: info.tripCount,
      routes: info.routeCount,
      assistantConfigured: geminiConfigured,
    });
  });

  app.get('/api/bootstrap', (_req, res) => {
    const snap = getSnapshot();
    res.json({
      routes: snap.routes,
      layouts: snap.layouts,
      trips: snap.trips,
      addOns: ADD_ON_OPTIONS,
    });
  });

  app.get('/api/routes', (_req, res) => {
    res.json(getSnapshot().routes);
  });

  app.get('/api/layouts', (_req, res) => {
    res.json(getSnapshot().layouts);
  });

  app.get('/api/trips', (_req, res) => {
    res.json(getSnapshot().trips);
  });

  app.get('/api/trips/code/:code', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const trip = getSnapshot().trips.find((t) => t.inviteCode.toUpperCase() === code);
    if (!trip) {
      res.status(404).json({ error: `No trip found for invite code "${code}".`, code: 'TRIP_NOT_FOUND' });
      return;
    }
    res.json(trip);
  });

  app.get('/api/trips/:id', (req, res) => {
    try {
      const snap = getSnapshot();
      const trip = findTrip(snap, req.params.id);
      const layout = findLayout(snap, trip.layoutId);
      const route = findRoute(snap, trip.routeId);
      res.json({
        trip,
        seats: buildSeatsForTrip(trip, layout, 'outbound'),
        returnSeats: trip.returnLeg?.enabled ? buildSeatsForTrip(trip, layout, 'return') : [],
        ledger: computeTripLedgerSummary(trip, route),
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  // CSV Exports (Manifest + Ledger)
  app.get('/api/trips/:id/export/manifest.csv', (req, res) => {
    try {
      const snap = getSnapshot();
      const trip = findTrip(snap, req.params.id);
      const route = findRoute(snap, trip.routeId);

      const header = [
        'Name',
        'Email',
        'Phone',
        'Party',
        'Pickup Stop',
        'Pickup Time',
        'Outbound Seat',
        'Return Seat',
        'Bags',
        'Preferences',
        'Dietary',
        'Accessibility Notes',
        'RSVP Status',
        'Outbound Checked In',
      ];
      const rows = trip.passengers.map((p) => {
        const pickup = formatPickupArrival(route, trip.departureId, p.pickupStopId);
        return [
          p.name,
          p.email,
          p.phone,
          p.partyTag ?? '',
          pickup.stop?.name ?? '',
          pickup.timeLabel,
          p.seatId ?? '',
          p.returnSeatId ?? '',
          p.baggageCount,
          (p.seatPreferences ?? []).join('; '),
          p.dietaryNotes,
          p.accessibilityNotes,
          p.rsvpStatus,
          p.boardingCheckedIn ? 'Yes' : 'No',
        ]
          .map(csvCell)
          .join(',');
      });
      const csv = [header.map(csvCell).join(','), ...rows].join('\n');
      const safeCode = trip.inviteCode.replace(/[^A-Z0-9]/gi, '');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="squadbus-${safeCode}-manifest.csv"`);
      res.send(csv);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/trips/:id/export/ledger.csv', (req, res) => {
    try {
      const snap = getSnapshot();
      const trip = findTrip(snap, req.params.id);
      const route = findRoute(snap, trip.routeId);
      const ledger = computeTripLedgerSummary(trip, route);

      const header = [
        'Passenger',
        'Outbound Fare USD',
        'Return Fare USD',
        'Extra Bags USD',
        'Add-Ons USD',
        'Total Bus USD',
        'Payment Status',
        'Method',
        'Receipt Number',
        'Paid At',
      ];
      const rows = trip.passengers.map((p) => {
        const bd = ledger.breakdowns[p.id];
        const rec = trip.payments.find((r) => r.passengerId === p.id);
        return [
          p.name,
          bd.baseFareUsd.toFixed(2),
          bd.returnFareUsd.toFixed(2),
          bd.baggageFeeUsd.toFixed(2),
          bd.addOnsUsd.toFixed(2),
          bd.totalUsd.toFixed(2),
          rec?.status ?? 'pending',
          rec?.methodLabel ?? 'Pending',
          rec?.receiptNumber ?? '',
          rec?.paidAt ?? '',
        ]
          .map(csvCell)
          .join(',');
      });
      const csv = [header.map(csvCell).join(','), ...rows].join('\n');
      const safeCode = trip.inviteCode.replace(/[^A-Z0-9]/gi, '');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="squadbus-${safeCode}-ledger.csv"`);
      res.send(csv);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips', async (req, res) => {
    try {
      const input = createTripSchema.parse(req.body);
      const trip = await runAtomic((db) => createNewTrip(db, input));
      res.status(201).json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/trips/:id', async (req, res) => {
    try {
      const input = updateTripSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const route = findRoute(db, target.routeId);
        if (input.name !== undefined) target.name = input.name;
        if (input.occasion !== undefined) target.occasion = input.occasion;
        if (input.seatHoldDeadline !== undefined) target.seatHoldDeadline = input.seatHoldDeadline;
        if (input.organizerNote !== undefined) target.organizerNote = input.organizerNote;
        if (input.departureId !== undefined) {
          const dep = route.departures.find((d) => d.id === input.departureId);
          if (!dep) throw new StoreError(400, 'INVALID_DEPARTURE', 'Invalid departure option.');
          target.departureId = dep.id;
          target.busNumber = dep.busNumber;
          for (const p of target.passengers) syncPaymentRecord(db, target, p);
        }
        if (input.returnLeg !== undefined) {
          if (input.returnLeg === null) {
            target.returnLeg = null;
          } else {
            const retDep = route.departures.find((d) => d.id === input.returnLeg!.departureId);
            if (!retDep) throw new StoreError(400, 'INVALID_DEPARTURE', 'Invalid return departure.');
            target.returnLeg = {
              enabled: input.returnLeg.enabled,
              departureId: retDep.id,
              departureDate: input.returnLeg.departureDate,
              busNumber: target.returnLeg?.busNumber ?? `${retDep.busNumber}R`,
              unavailableSeatIds: target.returnLeg?.unavailableSeatIds ?? ['6C'],
            };
          }
          for (const p of target.passengers) syncPaymentRecord(db, target, p);
        }
        if (input.paymentMode !== undefined) {
          target.paymentMode = input.paymentMode;
          for (const p of target.passengers) syncPaymentRecord(db, target, p);
        }
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/trips/:id', async (req, res) => {
    try {
      await runAtomic((db) => {
        const idx = db.trips.findIndex((t) => t.id === req.params.id);
        if (idx === -1) throw new StoreError(404, 'TRIP_NOT_FOUND', 'Trip not found.');
        db.trips.splice(idx, 1);
      });
      res.json({ deleted: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/passengers', async (req, res) => {
    try {
      const input = addPassengerSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const route = findRoute(db, target.routeId);
        if (!route.pickupStops.some((s) => s.id === input.pickupStopId)) {
          throw new StoreError(400, 'INVALID_STOP', 'Please choose a valid pickup stop for this route.');
        }

        const nowIso = new Date().toISOString();
        const passenger: Passenger = {
          id: `p-${crypto.randomUUID().slice(0, 8)}`,
          name: input.name,
          email: input.email,
          phone: input.phone,
          pickupStopId: input.pickupStopId,
          seatId: null,
          returnSeatId: null,
          seatHoldExpiresAt: null,
          baggageCount: input.baggageCount,
          addOns: input.addOns as AddOnKey[],
          dietaryNotes: input.dietaryNotes,
          accessibilityNotes: input.accessibilityNotes,
          seatPreferences: input.seatPreferences as SeatPreference[],
          sitWithPassengerId: input.sitWithPassengerId ?? null,
          rsvpStatus: input.rsvpStatus,
          boardingCheckedIn: false,
          returnCheckedIn: false,
          joinedAt: nowIso,
          partyTag: input.partyTag,
          lastNudgedAt: null,
        };
        target.passengers.push(passenger);
        if (input.seatId) {
          assignSeatAtomic(db, target, passenger.id, input.seatId.toUpperCase(), 24, 'outbound');
        }
        syncPaymentRecord(db, target, passenger);
        target.updatedAt = nowIso;
        return target;
      });
      res.status(201).json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/trips/:id/passengers/:pid', async (req, res) => {
    try {
      const input = updatePassengerSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const passenger = target.passengers.find((p) => p.id === req.params.pid);
        if (!passenger) {
          throw new StoreError(404, 'PASSENGER_NOT_FOUND', 'Passenger not found.');
        }
        if (input.name !== undefined) passenger.name = input.name;
        if (input.email !== undefined) passenger.email = input.email;
        if (input.phone !== undefined) passenger.phone = input.phone;
        if (input.pickupStopId !== undefined) {
          const route = findRoute(db, target.routeId);
          if (!route.pickupStops.some((s) => s.id === input.pickupStopId)) {
            throw new StoreError(400, 'INVALID_STOP', 'Invalid pickup stop.');
          }
          passenger.pickupStopId = input.pickupStopId;
        }
        if (input.baggageCount !== undefined) passenger.baggageCount = input.baggageCount;
        if (input.addOns !== undefined) passenger.addOns = input.addOns as AddOnKey[];
        if (input.dietaryNotes !== undefined) passenger.dietaryNotes = input.dietaryNotes;
        if (input.accessibilityNotes !== undefined) passenger.accessibilityNotes = input.accessibilityNotes;
        if (input.seatPreferences !== undefined) {
          passenger.seatPreferences = input.seatPreferences as SeatPreference[];
        }
        if (input.sitWithPassengerId !== undefined) {
          passenger.sitWithPassengerId = input.sitWithPassengerId;
        }
        if (input.boardingCheckedIn !== undefined) passenger.boardingCheckedIn = input.boardingCheckedIn;
        if (input.returnCheckedIn !== undefined) passenger.returnCheckedIn = input.returnCheckedIn;
        if (input.partyTag !== undefined) passenger.partyTag = input.partyTag;
        if (input.rsvpStatus !== undefined) {
          passenger.rsvpStatus = input.rsvpStatus;
          if (input.rsvpStatus === 'confirmed' || input.rsvpStatus === 'paid') {
            passenger.seatHoldExpiresAt = null;
          } else if (input.rsvpStatus === 'holding' && passenger.seatId && !passenger.seatHoldExpiresAt) {
            passenger.seatHoldExpiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
          } else if (input.rsvpStatus === 'invited') {
            passenger.seatHoldExpiresAt = null;
          }
        }
        syncPaymentRecord(db, target, passenger);
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/trips/:id/passengers/:pid', async (req, res) => {
    try {
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const idx = target.passengers.findIndex((p) => p.id === req.params.pid);
        if (idx === -1) throw new StoreError(404, 'PASSENGER_NOT_FOUND', 'Passenger not found.');
        target.passengers.splice(idx, 1);
        target.payments = target.payments.filter((r) => r.passengerId !== req.params.pid);
        for (const p of target.passengers) {
          if (p.sitWithPassengerId === req.params.pid) p.sitWithPassengerId = null;
        }
        for (const item of target.packingItems) {
          if (item.assigneePassengerId === req.params.pid) {
            item.assigneePassengerId = null;
            item.assigneeName = null;
          }
        }
        for (const exp of target.sharedExpenses) {
          exp.splitPassengerIds = exp.splitPassengerIds.filter((id) => id !== req.params.pid);
        }
        target.sharedExpenses = target.sharedExpenses.filter(
          (exp) => exp.paidByPassengerId !== req.params.pid && exp.splitPassengerIds.length > 0
        );
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/seats/assign', async (req, res) => {
    try {
      const input = assignSeatSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        return assignSeatAtomic(
          db,
          target,
          input.passengerId,
          input.seatId.toUpperCase(),
          input.holdHours,
          input.leg as TravelLeg
        );
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/seats/release', async (req, res) => {
    try {
      const input = releaseSeatSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const passenger = target.passengers.find((p) => p.id === input.passengerId);
        if (!passenger) throw new StoreError(404, 'PASSENGER_NOT_FOUND', 'Passenger not found.');
        if (input.leg === 'return') {
          passenger.returnSeatId = null;
        } else {
          passenger.seatId = null;
          passenger.seatHoldExpiresAt = null;
          if (passenger.rsvpStatus === 'holding') passenger.rsvpStatus = 'invited';
        }
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/seats/swap', async (req, res) => {
    try {
      const input = swapSeatsSchema.parse(req.body);
      const leg = input.leg as TravelLeg;
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        if (input.swaps && input.swaps.length > 0) {
          return applySeatSwapSuggestions(
            db,
            target,
            input.swaps.map((s) => ({
              passengerId: s.passengerId,
              passengerName: s.passengerName,
              fromSeatId: s.fromSeatId ?? null,
              toSeatId: s.toSeatId.toUpperCase(),
              reason: s.reason,
            })),
            leg
          );
        }
        if (!input.passengerAId || !input.passengerBId) {
          throw new StoreError(400, 'INVALID_SWAP', 'Choose two passengers to swap seats.');
        }
        const pA = target.passengers.find((p) => p.id === input.passengerAId);
        const pB = target.passengers.find((p) => p.id === input.passengerBId);
        if (!pA || !pB) {
          throw new StoreError(404, 'PASSENGER_NOT_FOUND', 'One or both passengers were not found.');
        }
        if (leg === 'return') {
          const tmp = pA.returnSeatId;
          pA.returnSeatId = pB.returnSeatId;
          pB.returnSeatId = tmp;
        } else {
          const tempSeat = pA.seatId;
          const tempExp = pA.seatHoldExpiresAt;
          pA.seatId = pB.seatId;
          pA.seatHoldExpiresAt = pB.seatHoldExpiresAt;
          pB.seatId = tempSeat;
          pB.seatHoldExpiresAt = tempExp;
          if (pA.seatId && pA.rsvpStatus === 'invited') pA.rsvpStatus = 'holding';
          if (pB.seatId && pB.rsvpStatus === 'invited') pB.rsvpStatus = 'holding';
        }
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/seats/find-adjacent', async (req, res) => {
    try {
      const input = findAdjacentSchema.parse(req.body);
      const leg = input.leg as TravelLeg;
      const payload = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const layout = findLayout(db, target.layoutId);
        const result = findAdjacentSeatBlock(target, layout, input.count, {
          preferFront: input.preferFront,
          ignorePassengerIds: input.holdForPassengerIds,
          leg,
        });
        if (!result) {
          throw new StoreError(
            409,
            'NO_SEATS_AVAILABLE',
            `There are fewer than ${input.count} open seats left on the ${leg} bus.`
          );
        }

        if (input.holdForPassengerIds && input.holdForPassengerIds.length > 0) {
          const count = Math.min(input.holdForPassengerIds.length, result.seatIds.length);
          const expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
          for (let i = 0; i < count; i++) {
            const p = target.passengers.find((m) => m.id === input.holdForPassengerIds![i]);
            if (p) {
              if (leg === 'return') {
                p.returnSeatId = result.seatIds[i];
              } else {
                p.seatId = result.seatIds[i];
                if (p.rsvpStatus === 'invited') p.rsvpStatus = 'holding';
                if (p.rsvpStatus === 'holding') p.seatHoldExpiresAt = expiresAt;
              }
            }
          }
          target.updatedAt = new Date().toISOString();
        }

        return { result, trip: target };
      });
      res.json(payload);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/seats/rebalance', async (req, res) => {
    try {
      const input = rebalanceSchema.parse(req.body);
      const result = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        return rebalanceSeatsByPreferences(db, target, input.leg as TravelLeg, input.includePaid);
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/holds/extend', async (req, res) => {
    try {
      const input = extendHoldSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const passenger = target.passengers.find((p) => p.id === input.passengerId);
        if (!passenger) throw new StoreError(404, 'PASSENGER_NOT_FOUND', 'Passenger not found.');
        const baseMs =
          passenger.seatHoldExpiresAt && new Date(passenger.seatHoldExpiresAt).getTime() > Date.now()
            ? new Date(passenger.seatHoldExpiresAt).getTime()
            : Date.now();
        passenger.seatHoldExpiresAt = new Date(baseMs + input.hours * 3600 * 1000).toISOString();
        if (passenger.seatId && passenger.rsvpStatus === 'invited') {
          passenger.rsvpStatus = 'holding';
        }
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/holds/release-expired', async (req, res) => {
    try {
      const payload = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const nowMs = Date.now();
        const releasedNames: string[] = [];
        const releasedSeatIds: string[] = [];
        for (const p of target.passengers) {
          if (isSeatHoldExpired(p, nowMs) && p.seatId) {
            releasedNames.push(p.name);
            releasedSeatIds.push(p.seatId);
            p.seatId = null;
            p.seatHoldExpiresAt = null;
            p.rsvpStatus = 'invited';
          }
        }
        target.updatedAt = new Date().toISOString();
        return { releasedCount: releasedSeatIds.length, releasedNames, releasedSeatIds, trip: target };
      });
      res.json(payload);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/payments/pay', async (req, res) => {
    try {
      const input = paySchema.parse(req.body);
      const payload = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const route = findRoute(db, target.routeId);
        const nowIso = new Date().toISOString();
        const receiptNumber = generateReceiptNumber();

        if (input.mode === 'all_remaining') {
          const ledger = computeTripLedgerSummary(target, route);
          const unpaid = target.passengers.filter((p) => {
            const rec = target.payments.find((r) => r.passengerId === p.id);
            return rec?.status !== 'paid';
          });
          if (unpaid.length === 0) {
            throw new StoreError(400, 'ALREADY_PAID', 'All passenger balances are already paid.');
          }
          for (const p of unpaid) {
            p.rsvpStatus = 'paid';
            p.seatHoldExpiresAt = null;
            syncPaymentRecord(db, target, p);
            const rec = target.payments.find((r) => r.passengerId === p.id);
            if (rec) {
              rec.status = 'paid';
              rec.methodLabel = input.methodLabel;
              rec.paidAt = nowIso;
              rec.receiptNumber = receiptNumber;
            }
          }
          target.updatedAt = nowIso;
          return {
            receiptNumber,
            amountPaidUsd: ledger.pendingUsd + ledger.overdueUsd,
            trip: target,
          };
        }

        if (!input.passengerId) {
          throw new StoreError(400, 'PASSENGER_REQUIRED', 'Select a passenger to record payment.');
        }
        const passenger = target.passengers.find((p) => p.id === input.passengerId);
        if (!passenger) {
          throw new StoreError(404, 'PASSENGER_NOT_FOUND', 'Passenger not found.');
        }
        passenger.rsvpStatus = 'paid';
        passenger.seatHoldExpiresAt = null;
        syncPaymentRecord(db, target, passenger);
        const rec = target.payments.find((r) => r.passengerId === passenger.id);
        if (rec) {
          rec.status = 'paid';
          rec.methodLabel = input.methodLabel;
          rec.paidAt = nowIso;
          rec.receiptNumber = receiptNumber;
        }
        target.updatedAt = nowIso;
        return {
          receiptNumber,
          amountPaidUsd: rec?.amountUsd ?? 0,
          trip: target,
        };
      });
      res.json(payload);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/payments/status', async (req, res) => {
    try {
      const input = markPaymentSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const passenger = target.passengers.find((p) => p.id === input.passengerId);
        if (!passenger) throw new StoreError(404, 'PASSENGER_NOT_FOUND', 'Passenger not found.');
        syncPaymentRecord(db, target, passenger);
        const rec = target.payments.find((r) => r.passengerId === passenger.id);
        if (rec) {
          rec.status = input.status;
          rec.paidAt = null;
          rec.receiptNumber = null;
          rec.methodLabel = 'Pending';
          if (passenger.rsvpStatus === 'paid') {
            passenger.rsvpStatus = passenger.seatId ? 'confirmed' : 'invited';
          }
        }
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Group Polls & Departure Voting
  app.post('/api/trips/:id/polls', async (req, res) => {
    try {
      const input = createPollSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        target.polls.unshift({
          id: `poll-${crypto.randomUUID().slice(0, 8)}`,
          question: input.question,
          kind: input.kind,
          status: 'open',
          createdAt: new Date().toISOString(),
          options: input.options.map((o) => ({
            id: `opt-${crypto.randomUUID().slice(0, 8)}`,
            label: o.label,
            sublabel: o.sublabel,
            linkedDepartureId: o.linkedDepartureId,
            linkedStopId: o.linkedStopId,
            votes: [],
          })),
        });
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.status(201).json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/polls/:pollId/vote', async (req, res) => {
    try {
      const input = votePollSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const poll = target.polls.find((p) => p.id === req.params.pollId);
        if (!poll) throw new StoreError(404, 'POLL_NOT_FOUND', 'Poll not found.');
        if (poll.status !== 'open') throw new StoreError(400, 'POLL_CLOSED', 'This poll is closed.');
        const option = poll.options.find((o) => o.id === input.optionId);
        if (!option) throw new StoreError(404, 'OPTION_NOT_FOUND', 'Poll option not found.');
        // Single-choice toggle per voter name
        for (const opt of poll.options) {
          opt.votes = opt.votes.filter((v) => v !== input.voterName);
        }
        option.votes.push(input.voterName);
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/polls/:pollId/close', async (req, res) => {
    try {
      const input = closePollSchema.parse(req.body);
      const payload = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const poll = target.polls.find((p) => p.id === req.params.pollId);
        if (!poll) throw new StoreError(404, 'POLL_NOT_FOUND', 'Poll not found.');
        const winner = [...poll.options].sort((a, b) => b.votes.length - a.votes.length)[0];
        poll.status = 'closed';
        poll.winningOptionId = winner?.id ?? null;

        let appliedDepartureLabel: string | null = null;
        if (input.applyWinner && winner?.linkedDepartureId) {
          const route = findRoute(db, target.routeId);
          const dep = route.departures.find((d) => d.id === winner.linkedDepartureId);
          if (dep) {
            target.departureId = dep.id;
            target.busNumber = dep.busNumber;
            appliedDepartureLabel = dep.label;
            for (const p of target.passengers) syncPaymentRecord(db, target, p);
          }
        }
        target.updatedAt = new Date().toISOString();
        return { trip: target, appliedDepartureLabel };
      });
      res.json(payload);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Packing List
  app.post('/api/trips/:id/packing', async (req, res) => {
    try {
      const input = createPackingItemSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const assignee = input.assigneePassengerId
          ? target.passengers.find((p) => p.id === input.assigneePassengerId)
          : undefined;
        target.packingItems.push({
          id: `pk-${crypto.randomUUID().slice(0, 8)}`,
          label: input.label,
          category: input.category,
          quantity: input.quantity,
          assigneePassengerId: assignee?.id ?? null,
          assigneeName: assignee?.name ?? null,
          packed: false,
          notes: input.notes,
        });
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.status(201).json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/trips/:id/packing/:itemId', async (req, res) => {
    try {
      const input = updatePackingItemSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const item = target.packingItems.find((i) => i.id === req.params.itemId);
        if (!item) throw new StoreError(404, 'ITEM_NOT_FOUND', 'Packing item not found.');
        if (input.packed !== undefined) item.packed = input.packed;
        if (input.quantity !== undefined) item.quantity = input.quantity;
        if (input.assigneePassengerId !== undefined) {
          if (input.assigneePassengerId === null) {
            item.assigneePassengerId = null;
            item.assigneeName = null;
          } else {
            const p = target.passengers.find((m) => m.id === input.assigneePassengerId);
            item.assigneePassengerId = p?.id ?? null;
            item.assigneeName = p?.name ?? null;
          }
        }
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/trips/:id/packing/:itemId', async (req, res) => {
    try {
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        target.packingItems = target.packingItems.filter((i) => i.id !== req.params.itemId);
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Shared Non-Bus Trip Expenses
  app.post('/api/trips/:id/expenses', async (req, res) => {
    try {
      const input = createExpenseSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        if (!target.passengers.some((p) => p.id === input.paidByPassengerId)) {
          throw new StoreError(400, 'INVALID_PAYER', 'Selected payer is not in this trip.');
        }
        const validSplit = input.splitPassengerIds.filter((pid) =>
          target.passengers.some((p) => p.id === pid)
        );
        if (validSplit.length === 0) {
          throw new StoreError(400, 'INVALID_SPLIT', 'Select at least one person to split this expense.');
        }
        target.sharedExpenses.unshift({
          id: `exp-${crypto.randomUUID().slice(0, 8)}`,
          title: input.title,
          category: input.category,
          paidByPassengerId: input.paidByPassengerId,
          amountUsd: Math.round(input.amountUsd * 100) / 100,
          splitPassengerIds: validSplit,
          date: input.date || new Date().toISOString().slice(0, 10),
          notes: input.notes,
        });
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.status(201).json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/trips/:id/expenses/:expId', async (req, res) => {
    try {
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        target.sharedExpenses = target.sharedExpenses.filter((e) => e.id !== req.params.expId);
        target.updatedAt = new Date().toISOString();
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Reminder / Nudge History
  app.post('/api/trips/:id/reminders', async (req, res) => {
    try {
      const input = createReminderSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const nowIso = new Date().toISOString();
        target.reminders.unshift({
          id: `rem-${crypto.randomUUID().slice(0, 8)}`,
          sentAt: nowIso,
          recipientPassengerIds: input.recipientPassengerIds,
          recipientNames: input.recipientNames,
          channel: input.channel,
          subject: input.subject,
          message: input.message,
        });
        const recipientNameSet = new Set(input.recipientNames.map((n) => n.toLowerCase()));
        for (const p of target.passengers) {
          if (
            input.recipientPassengerIds.includes(p.id) ||
            recipientNameSet.has(p.name.toLowerCase())
          ) {
            p.lastNudgedAt = nowIso;
          }
        }
        target.updatedAt = nowIso;
        return target;
      });
      res.status(201).json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Live Trip Day Status & Alerts
  app.patch('/api/trips/:id/trip-day', async (req, res) => {
    try {
      const input = updateTripDaySchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        if (input.phase !== undefined) target.tripDayStatus.phase = input.phase;
        if (input.currentStopId !== undefined) target.tripDayStatus.currentStopId = input.currentStopId;
        if (input.delayMinutes !== undefined) target.tripDayStatus.delayMinutes = input.delayMinutes;
        if (input.driverName !== undefined) target.tripDayStatus.driverName = input.driverName;
        if (input.driverPhone !== undefined) target.tripDayStatus.driverPhone = input.driverPhone;
        if (input.coachPlate !== undefined) target.tripDayStatus.coachPlate = input.coachPlate;
        target.tripDayStatus.lastUpdatedAt = new Date().toISOString();
        target.updatedAt = target.tripDayStatus.lastUpdatedAt;
        return target;
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/trip-day/alerts', async (req, res) => {
    try {
      const input = createTripAlertSchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        const nowIso = new Date().toISOString();
        target.tripDayStatus.alerts.unshift({
          id: `al-${crypto.randomUUID().slice(0, 8)}`,
          message: input.message,
          stopId: input.stopId ?? null,
          author: input.author,
          createdAt: nowIso,
        });
        target.tripDayStatus.lastUpdatedAt = nowIso;
        target.updatedAt = nowIso;
        return target;
      });
      res.status(201).json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/trips/:id/itinerary', async (req, res) => {
    try {
      const input = itineraryApplySchema.parse(req.body);
      const trip = await runAtomic((db) => {
        const target = findTrip(db, req.params.id);
        return mergeItineraryItems(
          target,
          input.items.map((item) => ({
            id: item.id || `it-${crypto.randomUUID().slice(0, 8)}`,
            time: item.time,
            title: item.title,
            location: item.location,
            notes: item.notes,
            category: item.category ?? 'activity',
          }))
        );
      });
      res.json(trip);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/assistant', assistantLimiter, async (req, res) => {
    try {
      const input = assistantRequestSchema.parse(req.body);
      const snap = getSnapshot();
      const trip = findTrip(snap, input.tripId);
      const route = findRoute(snap, trip.routeId);
      const layout = findLayout(snap, trip.layoutId);
      const proposal = await generateTripAssistantProposal(input.prompt, trip, route, layout);
      res.json(proposal);
    } catch (err) {
      handleError(res, err);
    }
  });

  // --- Admin Auth & Dispatch Portal API ---
  const adminAuthLimiter = createRateLimiter(15 * 60_000, 15);

  const requireAdmin: express.RequestHandler = (req, res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!verifyAdminToken(token)) {
      res.status(401).json({
        error: 'Admin sign-in required.',
        code: 'UNAUTHORIZED',
      });
      return;
    }
    next();
  };

  app.get('/api/admin/auth/status', (req, res) => {
    const snap = getSnapshot();
    const source = getAdminAuthSource(snap.adminAuth?.passwordHash);
    const token = extractBearerToken(req.headers.authorization);
    res.json({
      configured: source !== 'none',
      source,
      authenticated: verifyAdminToken(token),
    });
  });

  app.post('/api/admin/auth/setup', adminAuthLimiter, async (req, res) => {
    try {
      const input = adminSetupSchema.parse(req.body);
      const session = await runAtomic((db) => {
        const source = getAdminAuthSource(db.adminAuth?.passwordHash);
        if (source !== 'none') {
          throw new StoreError(
            409,
            'ADMIN_ALREADY_CONFIGURED',
            source === 'env'
              ? 'Admin passcode is already managed by server environment configuration.'
              : 'Admin password has already been claimed. Please sign in.'
          );
        }
        db.adminAuth = {
          passwordHash: hashPassword(input.password),
          claimedAt: new Date().toISOString(),
        };
        return issueAdminToken();
      });
      res.status(201).json(session);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/auth/login', adminAuthLimiter, (req, res) => {
    try {
      const input = adminLoginSchema.parse(req.body);
      const snap = getSnapshot();
      const source = getAdminAuthSource(snap.adminAuth?.passwordHash);
      if (source === 'none') {
        throw new StoreError(
          400,
          'ADMIN_NOT_CONFIGURED',
          'Set up the admin password first before signing in.'
        );
      }
      if (!verifyAdminPasscode(input.password, snap.adminAuth?.passwordHash)) {
        res.status(401).json({ error: 'Incorrect admin passcode.', code: 'INVALID_CREDENTIALS' });
        return;
      }
      res.json(issueAdminToken());
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/admin/auth/logout', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    res.json(buildAdminOverview(getSnapshot()));
  });

  // Fleet CRUD
  app.post('/api/admin/fleet', requireAdmin, async (req, res) => {
    try {
      const input = fleetBusCreateSchema.parse(req.body);
      const overview = await runAtomic((db) => {
        if (db.fleetBuses.some((b) => b.unitCode.toUpperCase() === input.unitCode.toUpperCase())) {
          throw new StoreError(409, 'DUPLICATE_UNIT', `Unit code "${input.unitCode}" already exists.`);
        }
        db.fleetBuses.unshift({
          id: `bus-${crypto.randomUUID().slice(0, 8)}`,
          unitCode: input.unitCode.toUpperCase(),
          name: input.name,
          layoutId: input.layoutId as BusLayoutId,
          plateNumber: input.plateNumber.toUpperCase(),
          homeHub: input.homeHub,
          region: input.region,
          status: input.status,
          mileage: input.mileage,
          dailyCharterRateUsd: Math.round(input.dailyCharterRateUsd * 100) / 100,
          amenities: input.amenities,
          notes: input.notes,
        });
        return buildAdminOverview(db);
      });
      res.status(201).json(overview);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/admin/fleet/:busId', requireAdmin, async (req, res) => {
    try {
      const input = fleetBusUpdateSchema.parse(req.body);
      const overview = await runAtomic((db) => {
        const bus = db.fleetBuses.find((b) => b.id === req.params.busId);
        if (!bus) throw new StoreError(404, 'BUS_NOT_FOUND', 'Fleet bus not found.');
        if (input.unitCode !== undefined) bus.unitCode = input.unitCode.toUpperCase();
        if (input.name !== undefined) bus.name = input.name;
        if (input.layoutId !== undefined) bus.layoutId = input.layoutId as BusLayoutId;
        if (input.plateNumber !== undefined) bus.plateNumber = input.plateNumber.toUpperCase();
        if (input.homeHub !== undefined) bus.homeHub = input.homeHub;
        if (input.region !== undefined) bus.region = input.region;
        if (input.status !== undefined) bus.status = input.status;
        if (input.mileage !== undefined) bus.mileage = input.mileage;
        if (input.dailyCharterRateUsd !== undefined) {
          bus.dailyCharterRateUsd = Math.round(input.dailyCharterRateUsd * 100) / 100;
        }
        if (input.amenities !== undefined) bus.amenities = input.amenities;
        if (input.notes !== undefined) bus.notes = input.notes;
        return buildAdminOverview(db);
      });
      res.json(overview);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/admin/fleet/:busId', requireAdmin, async (req, res) => {
    try {
      const overview = await runAtomic((db) => {
        const activeTrip = db.trips.find(
          (t) =>
            t.assignedBusId === req.params.busId &&
            t.bookingStatus !== 'cancelled' &&
            t.bookingStatus !== 'completed'
        );
        if (activeTrip) {
          throw new StoreError(
            409,
            'BUS_IN_USE',
            `Unassign this bus from "${activeTrip.name}" before removing it.`
          );
        }
        const idx = db.fleetBuses.findIndex((b) => b.id === req.params.busId);
        if (idx === -1) throw new StoreError(404, 'BUS_NOT_FOUND', 'Fleet bus not found.');
        db.fleetBuses.splice(idx, 1);
        return buildAdminOverview(db);
      });
      res.json(overview);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Driver CRUD
  app.post('/api/admin/drivers', requireAdmin, async (req, res) => {
    try {
      const input = driverCreateSchema.parse(req.body);
      const overview = await runAtomic((db) => {
        db.drivers.unshift({
          id: `drv-${crypto.randomUUID().slice(0, 8)}`,
          name: input.name,
          email: input.email,
          phone: input.phone,
          licenseNumber: input.licenseNumber.toUpperCase(),
          homeHub: input.homeHub,
          region: input.region,
          status: input.status,
          rating: input.rating,
          notes: input.notes,
        });
        return buildAdminOverview(db);
      });
      res.status(201).json(overview);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/admin/drivers/:driverId', requireAdmin, async (req, res) => {
    try {
      const input = driverUpdateSchema.parse(req.body);
      const overview = await runAtomic((db) => {
        const drv = db.drivers.find((d) => d.id === req.params.driverId);
        if (!drv) throw new StoreError(404, 'DRIVER_NOT_FOUND', 'Driver not found.');
        if (input.name !== undefined) drv.name = input.name;
        if (input.email !== undefined) drv.email = input.email;
        if (input.phone !== undefined) drv.phone = input.phone;
        if (input.licenseNumber !== undefined) drv.licenseNumber = input.licenseNumber.toUpperCase();
        if (input.homeHub !== undefined) drv.homeHub = input.homeHub;
        if (input.region !== undefined) drv.region = input.region;
        if (input.status !== undefined) drv.status = input.status;
        if (input.rating !== undefined) drv.rating = input.rating;
        if (input.notes !== undefined) drv.notes = input.notes;
        return buildAdminOverview(db);
      });
      res.json(overview);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/admin/drivers/:driverId', requireAdmin, async (req, res) => {
    try {
      const overview = await runAtomic((db) => {
        const activeTrip = db.trips.find(
          (t) =>
            t.assignedDriverId === req.params.driverId &&
            t.bookingStatus !== 'cancelled' &&
            t.bookingStatus !== 'completed'
        );
        if (activeTrip) {
          throw new StoreError(
            409,
            'DRIVER_IN_USE',
            `Unassign this driver from "${activeTrip.name}" before removing them.`
          );
        }
        const idx = db.drivers.findIndex((d) => d.id === req.params.driverId);
        if (idx === -1) throw new StoreError(404, 'DRIVER_NOT_FOUND', 'Driver not found.');
        db.drivers.splice(idx, 1);
        return buildAdminOverview(db);
      });
      res.json(overview);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Trip Dispatch (with bus/driver double-booking overlap checks)
  app.post('/api/admin/trips/:id/dispatch', requireAdmin, async (req, res) => {
    try {
      const input = dispatchSchema.parse(req.body);
      const overview = await runAtomic((db) => {
        const trip = findTrip(db, req.params.id);
        dispatchTripAssignment(db, trip, {
          assignedBusId: input.assignedBusId,
          assignedDriverId: input.assignedDriverId,
          bookingStatus: input.bookingStatus as CharterBookingStatus | undefined,
          tripDays: input.tripDays,
        });
        return buildAdminOverview(db);
      });
      res.json(overview);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Route & Pricing Catalog Management
  app.post('/api/admin/routes', requireAdmin, async (req, res) => {
    try {
      const input = routeCreateSchema.parse(req.body);
      const overview = await runAtomic((db) => {
        const slugBase = `${input.origin}-${input.destination}`
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 28);
        const routeId = `${slugBase}-${crypto.randomUUID().slice(0, 4)}`;
        const stopId = `${routeId}-stop-1`;
        const depId = `${routeId}-dep-1`;
        db.routes.push({
          id: routeId,
          origin: input.origin,
          destination: input.destination,
          title: input.title,
          subtitle: input.subtitle,
          region: input.region,
          durationMinutes: input.durationMinutes,
          distanceMiles: input.distanceMiles,
          baseFareUsd: Math.round(input.baseFareUsd * 100) / 100,
          layoutId: input.layoutId as BusLayoutId,
          fallbackArt: 'coastal',
          highlights: ['Direct charter', 'Group seating', 'Dedicated driver'],
          pickupStops: [
            {
              id: stopId,
              name: input.pickupStopName,
              address: input.pickupStopAddress,
              minutesOffset: 0,
            },
          ],
          departures: [
            {
              id: depId,
              time: input.departureTime,
              label: input.departureLabel,
              busNumber: input.busNumber.toUpperCase(),
              baseFareAdjustment: 0,
            },
          ],
        });
        return buildAdminOverview(db);
      });
      res.status(201).json(overview);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/admin/routes/:routeId', requireAdmin, async (req, res) => {
    try {
      const input = routeUpdateSchema.parse(req.body);
      const overview = await runAtomic((db) => {
        const route = findRoute(db, req.params.routeId);
        if (input.title !== undefined) route.title = input.title;
        if (input.subtitle !== undefined) route.subtitle = input.subtitle;
        if (input.region !== undefined) route.region = input.region;
        if (input.durationMinutes !== undefined) route.durationMinutes = input.durationMinutes;
        if (input.distanceMiles !== undefined) route.distanceMiles = input.distanceMiles;
        if (input.baseFareUsd !== undefined) {
          route.baseFareUsd = Math.round(input.baseFareUsd * 100) / 100;
        }
        if (input.layoutId !== undefined) route.layoutId = input.layoutId as BusLayoutId;
        for (const trip of db.trips) {
          if (trip.routeId === route.id) {
            for (const p of trip.passengers) syncPaymentRecord(db, trip, p);
          }
        }
        return buildAdminOverview(db);
      });
      res.json(overview);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/admin/routes/:routeId', requireAdmin, async (req, res) => {
    try {
      const overview = await runAtomic((db) => {
        const usedByTrip = db.trips.find((t) => t.routeId === req.params.routeId);
        if (usedByTrip) {
          throw new StoreError(
            409,
            'ROUTE_IN_USE',
            `Cannot delete this route while trip "${usedByTrip.name}" references it.`
          );
        }
        const idx = db.routes.findIndex((r) => r.id === req.params.routeId);
        if (idx === -1) throw new StoreError(404, 'ROUTE_NOT_FOUND', 'Route not found.');
        db.routes.splice(idx, 1);
        return buildAdminOverview(db);
      });
      res.json(overview);
    } catch (err) {
      handleError(res, err);
    }
  });

  // Protected CSV export of all bookings
  app.get('/api/admin/export/bookings.csv', requireAdmin, (_req, res) => {
    const snap = getSnapshot();
    const header = [
      'Invite Code',
      'Trip Name',
      'Route',
      'Region',
      'Departure Date',
      'Duration Days',
      'Booking Status',
      'Assigned Bus',
      'Assigned Driver',
      'Passengers',
      'Collected USD',
      'Total USD',
    ];
    const rows = snap.trips.map((trip) => {
      const route = snap.routes.find((r) => r.id === trip.routeId);
      const bus = snap.fleetBuses.find((b) => b.id === trip.assignedBusId);
      const drv = snap.drivers.find((d) => d.id === trip.assignedDriverId);
      const ledger = route ? computeTripLedgerSummary(trip, route) : null;
      return [
        trip.inviteCode,
        trip.name,
        route?.title ?? trip.routeId,
        route?.region ?? '',
        trip.departureDate,
        trip.tripDays ?? computeTripDays(trip.departureDate, trip.returnLeg?.departureDate),
        trip.bookingStatus ?? 'confirmed',
        bus ? `${bus.unitCode} (${bus.plateNumber})` : 'Unassigned',
        drv ? drv.name : 'Unassigned',
        trip.passengers.length,
        (ledger?.collectedUsd ?? 0).toFixed(2),
        (ledger?.totalTripUsd ?? 0).toFixed(2),
      ]
        .map(csvCell)
        .join(',');
    });
    const csv = [header.map(csvCell).join(','), ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="squadbus-all-bookings.csv"');
    res.send(csv);
  });

  // Explicit JSON 404 for unknown API endpoints
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
  });

  // Global error middleware (e.g. malformed JSON request bodies)
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const bodyErr = err as { type?: string; status?: number };
    if (bodyErr?.type === 'entity.parse.failed' || bodyErr?.status === 400) {
      res.status(400).json({ error: 'Invalid JSON request body.', code: 'INVALID_JSON' });
      return;
    }
    handleError(res, err);
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: '1y',
          immutable: true,
        })
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    } else {
      console.warn('[SquadBus] Production dist directory not found. Run "npm run build" first.');
    }
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `SquadBus server listening on http://localhost:${PORT} (${isProduction ? 'production' : 'development'})`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`[SquadBus] Received ${signal}. Shutting down gracefully...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => {
  console.error('[SquadBus] Unhandled promise rejection:', reason);
});

startServer().catch((err) => {
  console.error('Failed to start SquadBus server:', err);
  process.exit(1);
});
