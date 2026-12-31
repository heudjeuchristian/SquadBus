import type {
  AddOnKey,
  AdjacentSeatResult,
  AdminAuthStatus,
  AdminOverviewPayload,
  AIAssistantProposal,
  BootstrapPayload,
  BusLayoutId,
  BusStatus,
  CharterBookingStatus,
  DriverStatus,
  ExpenseCategory,
  GroupTrip,
  ItineraryItem,
  PackingCategory,
  PaymentMode,
  RebalanceResult,
  RsvpStatus,
  SeatPreference,
  SeatSwapSuggestion,
  TravelLeg,
  TripDayPhase,
} from '../../shared/types.ts';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
    ...options,
  });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const errObj = body as { error?: string; code?: string } | null;
    const message = errObj?.error || `Request failed (${res.status})`;
    const err = new Error(message) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = errObj?.code;
    throw err;
  }
  return body as T;
}

export const api = {
  bootstrap(): Promise<BootstrapPayload> {
    return requestJson<BootstrapPayload>('/api/bootstrap');
  },

  findTripByCode(code: string): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/code/${encodeURIComponent(code.trim())}`);
  },

  createTrip(payload: {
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
  }): Promise<GroupTrip> {
    return requestJson<GroupTrip>('/api/trips', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTrip(
    tripId: string,
    payload: {
      name?: string;
      occasion?: string;
      departureId?: string;
      seatHoldDeadline?: string;
      paymentMode?: PaymentMode;
      organizerNote?: string;
      returnLeg?: { enabled: boolean; departureId: string; departureDate: string } | null;
    }
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteTrip(tripId: string): Promise<{ deleted: boolean }> {
    return requestJson<{ deleted: boolean }>(`/api/trips/${tripId}`, { method: 'DELETE' });
  },

  addPassenger(
    tripId: string,
    payload: {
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
      seatId?: string | null;
    }
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/passengers`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updatePassenger(
    tripId: string,
    passengerId: string,
    payload: {
      name?: string;
      email?: string;
      phone?: string;
      pickupStopId?: string;
      baggageCount?: number;
      addOns?: AddOnKey[];
      dietaryNotes?: string;
      accessibilityNotes?: string;
      seatPreferences?: SeatPreference[];
      sitWithPassengerId?: string | null;
      rsvpStatus?: RsvpStatus;
      boardingCheckedIn?: boolean;
      returnCheckedIn?: boolean;
      partyTag?: string;
    }
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/passengers/${passengerId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  removePassenger(tripId: string, passengerId: string): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/passengers/${passengerId}`, {
      method: 'DELETE',
    });
  },

  assignSeat(
    tripId: string,
    passengerId: string,
    seatId: string,
    holdHours = 24,
    leg: TravelLeg = 'outbound'
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/seats/assign`, {
      method: 'POST',
      body: JSON.stringify({ passengerId, seatId, holdHours, leg }),
    });
  },

  releaseSeat(tripId: string, passengerId: string, leg: TravelLeg = 'outbound'): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/seats/release`, {
      method: 'POST',
      body: JSON.stringify({ passengerId, leg }),
    });
  },

  swapSeats(
    tripId: string,
    passengerAId: string,
    passengerBId: string,
    leg: TravelLeg = 'outbound'
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/seats/swap`, {
      method: 'POST',
      body: JSON.stringify({ passengerAId, passengerBId, leg }),
    });
  },

  applySeatSwaps(
    tripId: string,
    swaps: SeatSwapSuggestion[],
    leg: TravelLeg = 'outbound'
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/seats/swap`, {
      method: 'POST',
      body: JSON.stringify({ swaps, leg }),
    });
  },

  findAdjacentSeats(
    tripId: string,
    payload: {
      count: number;
      preferFront: boolean;
      leg?: TravelLeg;
      holdForPassengerIds?: string[];
    }
  ): Promise<{ result: AdjacentSeatResult; trip: GroupTrip }> {
    return requestJson<{ result: AdjacentSeatResult; trip: GroupTrip }>(
      `/api/trips/${tripId}/seats/find-adjacent`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
  },

  rebalanceSeats(
    tripId: string,
    leg: TravelLeg = 'outbound',
    includePaid = false
  ): Promise<RebalanceResult> {
    return requestJson<RebalanceResult>(`/api/trips/${tripId}/seats/rebalance`, {
      method: 'POST',
      body: JSON.stringify({ leg, includePaid }),
    });
  },

  extendHold(tripId: string, passengerId: string, hours = 24): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/holds/extend`, {
      method: 'POST',
      body: JSON.stringify({ passengerId, hours }),
    });
  },

  releaseExpiredHolds(tripId: string): Promise<{
    releasedCount: number;
    releasedNames: string[];
    releasedSeatIds: string[];
    trip: GroupTrip;
  }> {
    return requestJson(`/api/trips/${tripId}/holds/release-expired`, {
      method: 'POST',
    });
  },

  pay(
    tripId: string,
    payload: { mode: 'passenger' | 'all_remaining'; passengerId?: string; methodLabel: string }
  ): Promise<{ receiptNumber: string; amountPaidUsd: number; trip: GroupTrip }> {
    return requestJson(`/api/trips/${tripId}/payments/pay`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  markPaymentStatus(
    tripId: string,
    passengerId: string,
    status: 'pending' | 'overdue'
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/payments/status`, {
      method: 'POST',
      body: JSON.stringify({ passengerId, status }),
    });
  },

  createPoll(
    tripId: string,
    payload: {
      question: string;
      kind: 'departure' | 'pickup' | 'custom';
      options: Array<{ label: string; sublabel?: string; linkedDepartureId?: string }>;
    }
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/polls`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  votePoll(tripId: string, pollId: string, optionId: string, voterName: string): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/polls/${pollId}/vote`, {
      method: 'POST',
      body: JSON.stringify({ optionId, voterName }),
    });
  },

  closePoll(
    tripId: string,
    pollId: string,
    applyWinner = false
  ): Promise<{ trip: GroupTrip; appliedDepartureLabel: string | null }> {
    return requestJson(`/api/trips/${tripId}/polls/${pollId}/close`, {
      method: 'POST',
      body: JSON.stringify({ applyWinner }),
    });
  },

  addPackingItem(
    tripId: string,
    payload: {
      label: string;
      category: PackingCategory;
      quantity: number;
      assigneePassengerId?: string | null;
      notes?: string;
    }
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/packing`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updatePackingItem(
    tripId: string,
    itemId: string,
    payload: { packed?: boolean; assigneePassengerId?: string | null; quantity?: number }
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/packing/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deletePackingItem(tripId: string, itemId: string): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/packing/${itemId}`, {
      method: 'DELETE',
    });
  },

  addExpense(
    tripId: string,
    payload: {
      title: string;
      category: ExpenseCategory;
      paidByPassengerId: string;
      amountUsd: number;
      splitPassengerIds: string[];
      date?: string;
      notes?: string;
    }
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/expenses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteExpense(tripId: string, expId: string): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/expenses/${expId}`, {
      method: 'DELETE',
    });
  },

  logReminder(
    tripId: string,
    payload: {
      recipientPassengerIds: string[];
      recipientNames: string[];
      channel: 'email' | 'sms' | 'copy';
      subject: string;
      message: string;
    }
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/reminders`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTripDay(
    tripId: string,
    payload: {
      phase?: TripDayPhase;
      currentStopId?: string | null;
      delayMinutes?: number;
      driverName?: string;
      driverPhone?: string;
      coachPlate?: string;
    }
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/trip-day`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  postTripAlert(
    tripId: string,
    payload: { message: string; stopId?: string | null; author?: string }
  ): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/trip-day/alerts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  applyItinerary(tripId: string, items: ItineraryItem[]): Promise<GroupTrip> {
    return requestJson<GroupTrip>(`/api/trips/${tripId}/itinerary`, {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  askAssistant(tripId: string, prompt: string): Promise<AIAssistantProposal> {
    return requestJson<AIAssistantProposal>('/api/assistant', {
      method: 'POST',
      body: JSON.stringify({ tripId, prompt }),
    });
  },

  // Admin Portal API (token is held in React memory only)
  adminAuthStatus(token?: string | null): Promise<AdminAuthStatus> {
    return requestJson<AdminAuthStatus>('/api/admin/auth/status', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  },

  adminSetup(password: string): Promise<{ token: string; expiresAt: string }> {
    return requestJson<{ token: string; expiresAt: string }>('/api/admin/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  adminLogin(password: string): Promise<{ token: string; expiresAt: string }> {
    return requestJson<{ token: string; expiresAt: string }>('/api/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  adminLogout(token: string): Promise<{ ok: boolean }> {
    return requestJson<{ ok: boolean }>('/api/admin/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  adminOverview(token: string): Promise<AdminOverviewPayload> {
    return requestJson<AdminOverviewPayload>('/api/admin/overview', {
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  adminCreateBus(
    token: string,
    payload: {
      unitCode: string;
      name: string;
      layoutId: BusLayoutId;
      plateNumber: string;
      homeHub: string;
      region: string;
      status: BusStatus;
      mileage: number;
      dailyCharterRateUsd: number;
      notes?: string;
    }
  ): Promise<AdminOverviewPayload> {
    return requestJson<AdminOverviewPayload>('/api/admin/fleet', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  },

  adminUpdateBus(
    token: string,
    busId: string,
    payload: Partial<{
      status: BusStatus;
      dailyCharterRateUsd: number;
      mileage: number;
      homeHub: string;
      region: string;
      notes: string;
    }>
  ): Promise<AdminOverviewPayload> {
    return requestJson<AdminOverviewPayload>(`/api/admin/fleet/${busId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  },

  adminDeleteBus(token: string, busId: string): Promise<AdminOverviewPayload> {
    return requestJson<AdminOverviewPayload>(`/api/admin/fleet/${busId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  adminCreateDriver(
    token: string,
    payload: {
      name: string;
      email: string;
      phone: string;
      licenseNumber: string;
      homeHub: string;
      region: string;
      status: DriverStatus;
      notes?: string;
    }
  ): Promise<AdminOverviewPayload> {
    return requestJson<AdminOverviewPayload>('/api/admin/drivers', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  },

  adminUpdateDriver(
    token: string,
    driverId: string,
    payload: Partial<{
      status: DriverStatus;
      phone: string;
      homeHub: string;
      region: string;
      notes: string;
    }>
  ): Promise<AdminOverviewPayload> {
    return requestJson<AdminOverviewPayload>(`/api/admin/drivers/${driverId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  },

  adminDeleteDriver(token: string, driverId: string): Promise<AdminOverviewPayload> {
    return requestJson<AdminOverviewPayload>(`/api/admin/drivers/${driverId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  adminDispatchTrip(
    token: string,
    tripId: string,
    payload: {
      assignedBusId?: string | null;
      assignedDriverId?: string | null;
      bookingStatus?: CharterBookingStatus;
      tripDays?: number;
    }
  ): Promise<AdminOverviewPayload> {
    return requestJson<AdminOverviewPayload>(`/api/admin/trips/${tripId}/dispatch`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  },

  adminCreateRoute(
    token: string,
    payload: {
      origin: string;
      destination: string;
      title: string;
      subtitle?: string;
      region: string;
      durationMinutes: number;
      distanceMiles: number;
      baseFareUsd: number;
      layoutId: BusLayoutId;
      pickupStopName: string;
      pickupStopAddress: string;
      departureTime?: string;
      departureLabel?: string;
      busNumber?: string;
    }
  ): Promise<AdminOverviewPayload> {
    return requestJson<AdminOverviewPayload>('/api/admin/routes', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  },

  adminUpdateRoute(
    token: string,
    routeId: string,
    payload: Partial<{
      title: string;
      region: string;
      baseFareUsd: number;
      durationMinutes: number;
      distanceMiles: number;
    }>
  ): Promise<AdminOverviewPayload> {
    return requestJson<AdminOverviewPayload>(`/api/admin/routes/${routeId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  },

  adminDeleteRoute(token: string, routeId: string): Promise<AdminOverviewPayload> {
    return requestJson<AdminOverviewPayload>(`/api/admin/routes/${routeId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  async adminExportBookingsCsv(token: string): Promise<void> {
    const res = await fetch('/api/admin/export/bookings.csv', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error('Could not export bookings CSV.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'squadbus-all-bookings.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
