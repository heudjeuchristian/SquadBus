export type BusLayoutId = 'minibus-18' | 'coach-32' | 'luxury-48';

export type SeatPosition = 'window' | 'aisle' | 'middle';

export type SeatFeature = 'standard' | 'extra_legroom' | 'front_row' | 'power_outlet' | 'rear_bench';

export type SeatStatus = 'available' | 'held' | 'confirmed' | 'unavailable';

export type TravelLeg = 'outbound' | 'return';

export type SeatPreference = 'window' | 'aisle' | 'near_front' | 'motion_sensitive';

export interface SeatDefinition {
  id: string; // e.g., "1A", "3D"
  row: number; // 1-indexed
  col: number; // grid column index across bus width (aisle gap included)
  label: string;
  side: 'left' | 'right' | 'center';
  position: SeatPosition;
  features: SeatFeature[];
}

export interface SeatLandmark {
  id: string;
  type: 'driver' | 'door' | 'wc' | 'luggage' | 'galley' | 'aisle_label';
  label: string;
  rowStart: number;
  rowSpan?: number;
  colStart: number;
  colSpan?: number;
}

export interface BusLayout {
  id: BusLayoutId;
  name: string;
  capacity: number;
  rows: number;
  gridCols: number;
  aisleCol: number;
  description: string;
  amenities: string[];
  seats: SeatDefinition[];
  landmarks: SeatLandmark[];
}

export interface PickupStop {
  id: string;
  name: string;
  address: string;
  minutesOffset: number;
  notes?: string;
}

export interface DepartureOption {
  id: string;
  time: string;
  label: string;
  busNumber: string;
  baseFareAdjustment: number;
}

export interface Route {
  id: string;
  origin: string;
  destination: string;
  title: string;
  subtitle: string;
  region: string;
  durationMinutes: number;
  distanceMiles: number;
  baseFareUsd: number;
  layoutId: BusLayoutId;
  imageUrl?: string;
  fallbackArt?: 'desert' | 'coastal' | 'mountain' | 'vineyard';
  highlights: string[];
  pickupStops: PickupStop[];
  departures: DepartureOption[];
}

export type RsvpStatus = 'invited' | 'holding' | 'confirmed' | 'paid';

export type PaymentMode = 'organizer_pays_all' | 'individual';

export type PaymentStatus = 'paid' | 'pending' | 'overdue';

export type AddOnKey = 'extra_bag' | 'priority_boarding' | 'snack_box';

export interface AddOnOption {
  key: AddOnKey;
  label: string;
  description: string;
  priceUsd: number;
}

export interface Passenger {
  id: string;
  name: string;
  email: string;
  phone: string;
  isOrganizer?: boolean;
  pickupStopId: string;
  seatId: string | null;
  returnSeatId: string | null;
  seatHoldExpiresAt: string | null;
  baggageCount: number;
  addOns: AddOnKey[];
  dietaryNotes: string;
  accessibilityNotes: string;
  seatPreferences: SeatPreference[];
  sitWithPassengerId: string | null;
  rsvpStatus: RsvpStatus;
  boardingCheckedIn: boolean;
  returnCheckedIn: boolean;
  joinedAt: string;
  partyTag?: string;
  lastNudgedAt?: string | null;
}

export interface PaymentRecord {
  id: string;
  tripId: string;
  passengerId: string;
  coveredPassengerIds: string[];
  amountUsd: number;
  baseFareUsd: number;
  baggageFeeUsd: number;
  addOnsUsd: number;
  status: PaymentStatus;
  methodLabel: string;
  receiptNumber: string | null;
  paidAt: string | null;
  dueDate: string;
  notes?: string;
}

export interface ItineraryItem {
  id: string;
  time: string;
  title: string;
  location: string;
  notes: string;
  category?: 'travel' | 'food' | 'activity' | 'lodging';
}

export interface ReturnLeg {
  enabled: boolean;
  departureId: string;
  departureDate: string; // YYYY-MM-DD
  busNumber: string;
  unavailableSeatIds: string[];
}

export interface PollOption {
  id: string;
  label: string;
  sublabel?: string;
  linkedDepartureId?: string;
  linkedStopId?: string;
  votes: string[]; // voter names
}

export interface GroupPoll {
  id: string;
  question: string;
  kind: 'departure' | 'pickup' | 'custom';
  status: 'open' | 'closed';
  options: PollOption[];
  createdAt: string;
  winningOptionId?: string | null;
}

export type PackingCategory = 'gear' | 'food' | 'safety' | 'essentials';

export interface PackingItem {
  id: string;
  label: string;
  category: PackingCategory;
  quantity: number;
  assigneePassengerId: string | null;
  assigneeName: string | null;
  packed: boolean;
  notes?: string;
}

export type ExpenseCategory = 'lodging' | 'food' | 'tickets' | 'supplies' | 'other';

export interface SharedExpense {
  id: string;
  title: string;
  category: ExpenseCategory;
  paidByPassengerId: string;
  amountUsd: number;
  splitPassengerIds: string[];
  date: string; // YYYY-MM-DD
  notes?: string;
}

export interface ReminderLog {
  id: string;
  sentAt: string;
  recipientPassengerIds: string[];
  recipientNames: string[];
  channel: 'email' | 'sms' | 'copy';
  subject: string;
  message: string;
}

export type TripDayPhase = 'upcoming' | 'boarding' | 'en_route' | 'arrived';

export interface TripDayAlert {
  id: string;
  message: string;
  stopId?: string | null;
  author: string;
  createdAt: string;
}

export interface TripDayStatus {
  phase: TripDayPhase;
  currentStopId: string | null;
  delayMinutes: number;
  driverName: string;
  driverPhone: string;
  coachPlate: string;
  lastUpdatedAt: string;
  alerts: TripDayAlert[];
}

export interface Seat {
  id: string;
  definition: SeatDefinition;
  status: SeatStatus;
  passengerId: string | null;
  passengerName: string | null;
  isExpiredHold: boolean;
  holdExpiresAt: string | null;
}

export type BusStatus = 'active' | 'maintenance' | 'retired';

export type DriverStatus = 'available' | 'assigned' | 'off_duty';

export type CharterBookingStatus = 'pending_review' | 'confirmed' | 'dispatched' | 'completed' | 'cancelled';

export interface FleetBus {
  id: string;
  unitCode: string;
  name: string;
  layoutId: BusLayoutId;
  plateNumber: string;
  homeHub: string;
  region: string;
  status: BusStatus;
  mileage: number;
  dailyCharterRateUsd: number;
  amenities: string[];
  notes?: string;
}

export interface Driver {
  id: string;
  name: string;
  email: string;
  phone: string;
  licenseNumber: string;
  homeHub: string;
  region: string;
  status: DriverStatus;
  rating: number;
  notes?: string;
}

export interface GroupTrip {
  id: string;
  inviteCode: string;
  name: string;
  occasion: string;
  routeId: string;
  departureId: string;
  departureDate: string;
  busNumber: string;
  layoutId: BusLayoutId;
  seatHoldDeadline: string;
  paymentMode: PaymentMode;
  organizerNote: string;
  createdAt: string;
  updatedAt: string;
  unavailableSeatIds: string[];
  returnLeg?: ReturnLeg | null;
  passengers: Passenger[];
  payments: PaymentRecord[];
  itinerary: ItineraryItem[];
  polls: GroupPoll[];
  packingItems: PackingItem[];
  sharedExpenses: SharedExpense[];
  reminders: ReminderLog[];
  tripDayStatus: TripDayStatus;
  // Fleet & business dispatch fields
  assignedBusId?: string | null;
  assignedDriverId?: string | null;
  bookingStatus?: CharterBookingStatus;
  tripDays?: number;
}

export interface SeatSwapSuggestion {
  passengerId: string;
  passengerName: string;
  fromSeatId: string | null;
  toSeatId: string;
  reason: string;
}

export interface ReminderDraft {
  subject: string;
  recipientNames: string[];
  message: string;
}

export type AIProposalKind = 'seat_swap' | 'reminder' | 'itinerary' | 'info';

export interface AIAssistantProposal {
  id: string;
  prompt: string;
  kind: AIProposalKind;
  summary: string;
  details: string[];
  seatSwaps: SeatSwapSuggestion[];
  reminderDraft: ReminderDraft | null;
  itineraryItems: ItineraryItem[];
  followUpSuggestions: string[];
  createdAt: string;
  applied?: boolean;
}

export interface PassengerCostBreakdown {
  passengerId: string;
  baseFareUsd: number;
  returnFareUsd: number;
  extraBagsCount: number;
  baggageFeeUsd: number;
  addOnsUsd: number;
  totalUsd: number;
}

export interface TripLedgerSummary {
  totalTripUsd: number;
  collectedUsd: number;
  pendingUsd: number;
  overdueUsd: number;
  progressPercent: number;
  paidCount: number;
  pendingCount: number;
  overdueCount: number;
  breakdowns: Record<string, PassengerCostBreakdown>;
}

export interface SharedExpenseSettlement {
  fromPassengerId: string;
  fromName: string;
  toPassengerId: string;
  toName: string;
  amountUsd: number;
}

export interface SharedExpensesSummary {
  totalSharedUsd: number;
  netByPassenger: Record<string, number>; // positive = owed money, negative = owes money
  paidByPassenger: Record<string, number>;
  shareByPassenger: Record<string, number>;
  settlements: SharedExpenseSettlement[];
}

export interface SeatPreferenceIssue {
  passengerId: string;
  passengerName: string;
  seatId: string | null;
  issue: string;
}

export interface RebalanceResult {
  movedCount: number;
  moves: SeatSwapSuggestion[];
  remainingIssues: SeatPreferenceIssue[];
  trip: GroupTrip;
}

export interface BootstrapPayload {
  routes: Route[];
  layouts: BusLayout[];
  trips: GroupTrip[];
  addOns: AddOnOption[];
}

export interface AdjacentSeatResult {
  seatIds: string[];
  strategy: 'same_row' | 'across_aisle' | 'adjacent_rows';
  explanation: string;
  averageRow: number;
}

export interface AdminAuthStatus {
  configured: boolean;
  source: 'env' | 'claimed' | 'none';
  authenticated: boolean;
}

export interface AdminRegionSummary {
  region: string;
  trips: number;
  passengers: number;
  collectedUsd: number;
  totalUsd: number;
}

export interface AdminOverviewPayload {
  metrics: {
    totalTrips: number;
    activeTrips: number;
    pendingReviewCount: number;
    totalPassengers: number;
    totalRevenueUsd: number;
    collectedRevenueUsd: number;
    pendingRevenueUsd: number;
    fleetTotal: number;
    fleetActive: number;
    fleetMaintenance: number;
    driversTotal: number;
    driversAvailable: number;
    utilizationPercent: number;
  };
  regionSummaries: AdminRegionSummary[];
  routes: Route[];
  layouts: BusLayout[];
  trips: GroupTrip[];
  fleetBuses: FleetBus[];
  drivers: Driver[];
}
