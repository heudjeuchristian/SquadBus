import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import type {
  AIAssistantProposal,
  BusLayout,
  GroupTrip,
  Route,
} from '../shared/types.ts';
import {
  computeTripLedgerSummary,
  formatCurrency,
  formatPickupArrival,
  getArrivalTime,
} from '../shared/pricing.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const PROPOSAL_JSON_SCHEMA = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      enum: ['seat_swap', 'reminder', 'itinerary', 'info'],
      description: 'The primary action category of this response.',
    },
    summary: {
      type: 'string',
      description: 'Clear, helpful 1-2 sentence answer for the trip organizer or guest.',
    },
    details: {
      type: 'array',
      items: { type: 'string' },
      description: 'Short factual bullets supporting the answer (names, amounts, seat IDs, times).',
    },
    seatSwaps: {
      type: 'array',
      description: 'Optional list of concrete seat reassignment proposals. Only include real passengerIds and available/swappable seatIds from the context.',
      items: {
        type: 'object',
        properties: {
          passengerId: { type: 'string' },
          passengerName: { type: 'string' },
          fromSeatId: { type: 'string' },
          toSeatId: { type: 'string' },
          reason: { type: 'string' },
        },
        required: ['passengerId', 'passengerName', 'toSeatId', 'reason'],
      },
    },
    reminderDraft: {
      type: 'object',
      description: 'Optional draft message to remind unpaid or holding passengers. Omit or set empty message if not relevant.',
      properties: {
        subject: { type: 'string' },
        recipientNames: {
          type: 'array',
          items: { type: 'string' },
        },
        message: { type: 'string' },
      },
      required: ['subject', 'recipientNames', 'message'],
    },
    itineraryItems: {
      type: 'array',
      description: 'Optional suggested itinerary items timed relative to the bus arrival time.',
      items: {
        type: 'object',
        properties: {
          time: { type: 'string' },
          title: { type: 'string' },
          location: { type: 'string' },
          notes: { type: 'string' },
          category: { type: 'string', enum: ['travel', 'food', 'activity', 'lodging'] },
        },
        required: ['time', 'title', 'location', 'notes', 'category'],
      },
    },
    followUpSuggestions: {
      type: 'array',
      items: { type: 'string' },
      description: '2-3 concise follow-up questions the user can click next.',
    },
  },
  required: ['kind', 'summary', 'details', 'seatSwaps', 'itineraryItems', 'followUpSuggestions'],
};

function buildTripContextSummary(trip: GroupTrip, route: Route, layout: BusLayout): string {
  const dep = route.departures.find((d) => d.id === trip.departureId) ?? route.departures[0];
  const arrivalTime = getArrivalTime(route, trip.departureId);
  const ledger = computeTripLedgerSummary(trip, route);

  const occupiedByGroup = new Set(trip.passengers.map((p) => p.seatId).filter(Boolean) as string[]);
  const unavailableSet = new Set(trip.unavailableSeatIds);
  const freeSeats = layout.seats
    .filter((s) => !unavailableSet.has(s.id) && !occupiedByGroup.has(s.id))
    .map((s) => s.id);

  // Group free seats by row for easy reasoning
  const freeByRow: string[] = [];
  for (let r = 1; r <= layout.rows; r++) {
    const rowFree = layout.seats
      .filter((s) => s.row === r && !unavailableSet.has(s.id) && !occupiedByGroup.has(s.id))
      .map((s) => s.id);
    if (rowFree.length > 0) {
      freeByRow.push(`Row ${r}: ${rowFree.join(', ')}`);
    }
  }

  const passengerLines = trip.passengers.map((p) => {
    const payment = trip.payments.find((r) => r.passengerId === p.id);
    const breakdown = ledger.breakdowns[p.id];
    const pickup = formatPickupArrival(route, trip.departureId, p.pickupStopId);
    const expiredFlag =
      p.rsvpStatus === 'holding' && p.seatHoldExpiresAt && new Date(p.seatHoldExpiresAt).getTime() < Date.now()
        ? ' [HOLD EXPIRED]'
        : '';
    return `- id=${p.id} | name="${p.name}" | seat=${p.seatId ?? 'UNASSIGNED'} | rsvp=${p.rsvpStatus}${expiredFlag} | payment=${payment?.status ?? 'pending'} (${formatCurrency(breakdown?.totalUsd ?? 0)}) | pickup="${pickup.stop?.name ?? ''} @ ${pickup.timeLabel}" | bags=${p.baggageCount} | dietary="${p.dietaryNotes || 'none'}" | notes="${p.accessibilityNotes || 'none'}" | party="${p.partyTag || ''}"`;
  });

  return [
    `TRIP: "${trip.name}" (${trip.occasion}) | Invite code: ${trip.inviteCode}`,
    `ROUTE: ${route.origin} -> ${route.destination} (${route.title}), ${route.durationMinutes} min, Bus ${trip.busNumber}`,
    `DEPARTURE: ${trip.departureDate} at ${dep?.label ?? dep?.time} -> Estimated Arrival: ${arrivalTime}`,
    `BUS LAYOUT: ${layout.name} (${layout.capacity} seats, ${layout.rows} rows, ${layout.id === 'minibus-18' ? '1+2 layout (A | B C; Row 6 is 6A 6B 6C bench)' : '2+2 layout (A B | C D)'})`,
    `SEAT HOLD DEADLINE: ${trip.seatHoldDeadline}`,
    `PAYMENT MODE: ${trip.paymentMode} | Collected: ${formatCurrency(ledger.collectedUsd)} / ${formatCurrency(ledger.totalTripUsd)} (${ledger.progressPercent}%) | Paid: ${ledger.paidCount}, Pending: ${ledger.pendingCount}, Overdue: ${ledger.overdueCount}`,
    `UNAVAILABLE SEATS (other public travelers, NEVER assign these): ${trip.unavailableSeatIds.join(', ') || 'none'}`,
    `OPEN/AVAILABLE SEATS BY ROW (${freeSeats.length} open total):`,
    freeByRow.length > 0 ? freeByRow.join(' | ') : 'None open',
    `PASSENGER MANIFEST:`,
    ...passengerLines,
    `EXISTING ITINERARY ITEMS: ${trip.itinerary.length > 0 ? trip.itinerary.map((i) => `${i.time} ${i.title}`).join('; ') : 'None yet'}`,
  ].join('\n');
}

export async function generateTripAssistantProposal(
  prompt: string,
  trip: GroupTrip,
  route: Route,
  layout: BusLayout
): Promise<AIAssistantProposal> {
  const ai = getGeminiClient();
  const context = buildTripContextSummary(trip, route, layout);

  const systemInstruction = `You are the SquadBus Group Trip Assistant embedded inside a live collaborative bus trip room.
Always ground every seat ID, passenger ID, payment amount, stop time, and arrival time strictly in the provided trip context.
Rules:
1. For seating requests (e.g., sitting together near the front, swapping seats):
   - Set kind = "seat_swap".
   - Propose concrete seatSwaps using ONLY valid passengerId and passengerName values from the manifest.
   - NEVER assign a seat in UNAVAILABLE SEATS.
   - Ensure no two passengers end up in the same seat after applying all proposed seatSwaps together (either use OPEN/AVAILABLE seats or do a valid swap between group members).
   - Prefer front rows (Row 1, Row 2, Row 3...) and same-row contiguous seats when requested.
   - If a requested passenger has an existing seat, include it in fromSeatId (or "" if unassigned).
2. For payment / overdue / reminder requests (e.g., "Who still hasn't paid?", "Draft a friendly reminder"):
   - Set kind = "reminder".
   - List exact names, amounts due, and statuses in details.
   - Populate reminderDraft with a warm, ready-to-send message, recipientNames, and subject line.
   - Set seatSwaps = [] and itineraryItems = [].
3. For itinerary / schedule / weekend planning requests:
   - Set kind = "itinerary".
   - Build realistic itineraryItems starting right after the trip's Estimated Arrival time in the destination city (${route.destination}).
   - Keep notes concise and practical for a group arriving by coach.
   - Set seatSwaps = [].
4. For general questions (pickup stops, luggage, dietary notes, headcount):
   - Set kind = "info".
   - Answer concisely using exact numbers from the manifest.
5. Keep summary concise (1-2 friendly sentences) and provide 2-3 useful followUpSuggestions.`;

  const input = `Current Trip Context:\n${context}\n\nUser Request:\n${prompt}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input,
    system_instruction: systemInstruction,
    store: false,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: PROPOSAL_JSON_SCHEMA,
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('The assistant returned an empty response. Please try again.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error('Could not parse structured response from the assistant. Please retry your request.');
  }

  const validSeatIds = new Set(layout.seats.map((s) => s.id));
  const unavailableSet = new Set(trip.unavailableSeatIds);
  const validPassengerMap = new Map(trip.passengers.map((p) => [p.id, p]));

  const rawSwaps = Array.isArray(parsed.seatSwaps) ? parsed.seatSwaps : [];
  const safeSwaps = rawSwaps
    .map((item) => {
      const s = item as Record<string, unknown>;
      const passengerId = String(s.passengerId ?? '');
      const toSeatId = String(s.toSeatId ?? '').toUpperCase();
      const passenger = validPassengerMap.get(passengerId);
      if (!passenger || !validSeatIds.has(toSeatId) || unavailableSet.has(toSeatId)) {
        return null;
      }
      return {
        passengerId: passenger.id,
        passengerName: passenger.name,
        fromSeatId: passenger.seatId,
        toSeatId,
        reason: String(s.reason ?? 'Grouped seating suggestion'),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const rawReminder = parsed.reminderDraft as Record<string, unknown> | undefined;
  const reminderDraft =
    rawReminder && typeof rawReminder.message === 'string' && rawReminder.message.trim().length > 0
      ? {
          subject: String(rawReminder.subject ?? `Reminder: ${trip.name}`),
          recipientNames: Array.isArray(rawReminder.recipientNames)
            ? rawReminder.recipientNames.map(String)
            : [],
          message: rawReminder.message.trim(),
        }
      : null;

  const rawItinerary = Array.isArray(parsed.itineraryItems) ? parsed.itineraryItems : [];
  const itineraryItems = rawItinerary.map((item) => {
    const it = item as Record<string, unknown>;
    const cat = String(it.category ?? 'activity');
    const safeCat =
      cat === 'travel' || cat === 'food' || cat === 'activity' || cat === 'lodging' ? cat : 'activity';
    return {
      id: `it-${crypto.randomUUID().slice(0, 8)}`,
      time: String(it.time ?? ''),
      title: String(it.title ?? 'Activity'),
      location: String(it.location ?? route.destination),
      notes: String(it.notes ?? ''),
      category: safeCat as 'travel' | 'food' | 'activity' | 'lodging',
    };
  });

  const kindRaw = String(parsed.kind ?? 'info');
  const kind =
    kindRaw === 'seat_swap' || kindRaw === 'reminder' || kindRaw === 'itinerary' || kindRaw === 'info'
      ? kindRaw
      : 'info';

  return {
    id: `ai-${crypto.randomUUID().slice(0, 8)}`,
    prompt,
    kind,
    summary: String(parsed.summary ?? 'Here is a summary based on your trip details.'),
    details: Array.isArray(parsed.details) ? parsed.details.map(String) : [],
    seatSwaps: safeSwaps,
    reminderDraft,
    itineraryItems,
    followUpSuggestions: Array.isArray(parsed.followUpSuggestions)
      ? parsed.followUpSuggestions.map(String).slice(0, 4)
      : [],
    createdAt: new Date().toISOString(),
  };
}
