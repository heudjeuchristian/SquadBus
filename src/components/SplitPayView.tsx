import { useMemo, useState } from 'react';
import { CreditCard, Download, Printer, ReceiptText, X } from 'lucide-react';
import type {
  AddOnKey,
  ExpenseCategory,
  GroupTrip,
  Passenger,
  PaymentMode,
  PaymentRecord,
  Route,
} from '../../shared/types.ts';
import {
  ADD_ON_OPTIONS,
  computeTripLedgerSummary,
  formatCurrency,
  formatPaymentStatusLabel,
} from '../../shared/pricing.ts';
import { SharedExpensesSection } from './SharedExpensesSection.tsx';

interface SplitPayViewProps {
  trip: GroupTrip;
  route: Route;
  role: 'organizer' | 'guest';
  onChangePaymentMode: (mode: PaymentMode) => Promise<void>;
  onUpdatePassengerAddOns: (passengerId: string, addOns: AddOnKey[]) => Promise<void>;
  onPay: (payload: {
    mode: 'passenger' | 'all_remaining';
    passengerId?: string;
    methodLabel: string;
  }) => Promise<{ receiptNumber: string; amountPaidUsd: number }>;
  onMarkStatus: (passengerId: string, status: 'pending' | 'overdue') => Promise<void>;
  onAddExpense: (payload: {
    title: string;
    category: ExpenseCategory;
    paidByPassengerId: string;
    amountUsd: number;
    splitPassengerIds: string[];
    notes?: string;
  }) => Promise<void>;
  onDeleteExpense: (expId: string) => Promise<void>;
}

const CHECKOUT_METHODS = [
  'Visa •••• 4242',
  'Apple Pay',
  'Mastercard •••• 8810',
  'Bank Transfer (ACH)',
];

function paymentStatusClass(status: PaymentRecord['status']): string {
  switch (status) {
    case 'paid':
      return 'text-[#15803D] font-medium';
    case 'overdue':
      return 'text-[#B91C1C] font-medium';
    case 'pending':
      return 'text-[#B45309] font-medium';
  }
}

export function SplitPayView({
  trip,
  route,
  role,
  onChangePaymentMode,
  onUpdatePassengerAddOns,
  onPay,
  onMarkStatus,
  onAddExpense,
  onDeleteExpense,
}: SplitPayViewProps) {
  const [subTab, setSubTab] = useState<'bus' | 'shared'>('bus');
  const ledger = useMemo(() => computeTripLedgerSummary(trip, route), [trip, route]);
  const [checkoutTarget, setCheckoutTarget] = useState<{
    mode: 'passenger' | 'all_remaining';
    passenger?: Passenger;
    amountUsd: number;
  } | null>(null);
  const [methodLabel, setMethodLabel] = useState(CHECKOUT_METHODS[0]);
  const [receiptModal, setReceiptModal] = useState<{
    receiptNumber: string;
    payerLabel: string;
    amountUsd: number;
    methodLabel: string;
    paidAt: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const remainingTotal = ledger.pendingUsd + ledger.overdueUsd;

  async function submitCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!checkoutTarget) return;
    setBusy(true);
    try {
      const result = await onPay({
        mode: checkoutTarget.mode,
        passengerId: checkoutTarget.passenger?.id,
        methodLabel,
      });
      setReceiptModal({
        receiptNumber: result.receiptNumber,
        payerLabel:
          checkoutTarget.mode === 'all_remaining'
            ? 'Organizer (All remaining seats)'
            : checkoutTarget.passenger?.name ?? 'Passenger',
        amountUsd: result.amountPaidUsd,
        methodLabel,
        paidAt: new Date().toLocaleString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        }),
      });
      setCheckoutTarget(null);
    } finally {
      setBusy(false);
    }
  }

  function toggleAddOn(p: Passenger, key: AddOnKey) {
    const has = p.addOns.includes(key);
    const next = has ? p.addOns.filter((k) => k !== key) : [...p.addOns, key];
    void onUpdatePassengerAddOns(p.id, next);
  }

  return (
    <div className="space-y-8 pb-12">
      {/* Header & Exports */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs text-[#585E59]">
            {trip.name} · {route.title}
            {trip.returnLeg?.enabled ? ' · Round-trip' : ' · One-way'}
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-[#181B18]">
            Split-Pay &amp; Group Ledger
          </h1>
          <p className="mt-1 text-sm text-[#585E59]">
            Track bus fares, optional add-ons, and shared non-bus trip expenses in one place.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <a
            href={`/api/trips/${trip.id}/export/ledger.csv`}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9]"
          >
            <Download className="h-3.5 w-3.5" />
            Export Ledger CSV
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9]"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / PDF
          </button>
        </div>
      </div>

      {/* Sub-Tabs: Bus Fare Ledger vs Shared Trip Expenses */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-[#EFEFE9] p-1">
          <button
            type="button"
            onClick={() => setSubTab('bus')}
            className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'bus' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
            }`}
          >
            Bus Fare Ledger
          </button>
          <button
            type="button"
            onClick={() => setSubTab('shared')}
            className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors whitespace-nowrap ${
              subTab === 'shared' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
            }`}
          >
            Shared Trip Expenses ({(trip.sharedExpenses ?? []).length})
          </button>
        </div>

        {subTab === 'bus' && (
          <div className="inline-flex rounded-xl bg-[#EFEFE9] p-1">
            <button
              type="button"
              onClick={() => onChangePaymentMode('individual')}
              className={`min-h-[34px] rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                trip.paymentMode === 'individual'
                  ? 'bg-white text-[#181B18] shadow-xs'
                  : 'text-[#585E59]'
              }`}
            >
              Everyone Pays Share
            </button>
            <button
              type="button"
              onClick={() => onChangePaymentMode('organizer_pays_all')}
              className={`min-h-[34px] rounded-lg px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                trip.paymentMode === 'organizer_pays_all'
                  ? 'bg-white text-[#181B18] shadow-xs'
                  : 'text-[#585E59]'
              }`}
            >
              Organizer Pays All
            </button>
          </div>
        )}
      </div>

      {subTab === 'shared' ? (
        <SharedExpensesSection
          trip={trip}
          onAddExpense={onAddExpense}
          onDeleteExpense={onDeleteExpense}
        />
      ) : (
        <>
          {/* Live Progress Card */}
          <section className="rounded-2xl border border-[#E4E3DC] bg-white p-6 sm:p-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs text-[#585E59]">Total Collected vs. Bus Trip Total</p>
                <div className="mt-1 flex items-baseline gap-2.5">
                  <span className="font-mono text-4xl font-semibold text-[#181B18] tabular-nums">
                    {formatCurrency(ledger.collectedUsd)}
                  </span>
                  <span className="font-mono text-sm text-[#585E59] tabular-nums">
                    of {formatCurrency(ledger.totalTripUsd)} ({ledger.progressPercent}%)
                  </span>
                </div>
              </div>

              {remainingTotal > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setCheckoutTarget({
                      mode: 'all_remaining',
                      amountUsd: remainingTotal,
                    })
                  }
                  className="no-print inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0F5C4D] px-5 py-2 text-sm font-medium text-white hover:bg-[#0B463A] whitespace-nowrap shrink-0"
                >
                  <CreditCard className="h-4 w-4" />
                  {trip.paymentMode === 'organizer_pays_all'
                    ? `Pay Trip Balance (${formatCurrency(remainingTotal)})`
                    : `Cover Remaining (${formatCurrency(remainingTotal)})`}
                </button>
              )}
            </div>

            <div className="mt-5 h-3 w-full overflow-hidden rounded-full bg-[#EFEFE9]">
              <div
                className="h-full rounded-full bg-[#0F5C4D] transition-all duration-300"
                style={{ width: `${ledger.progressPercent}%` }}
              />
            </div>

            <div className="mt-6 grid grid-cols-3 divide-x divide-[#E4E3DC] border-t border-[#E4E3DC] pt-5">
              <div className="pr-4">
                <p className="text-xs text-[#585E59]">Paid</p>
                <p className="mt-1 font-mono text-lg font-semibold text-[#15803D] tabular-nums">
                  {formatCurrency(ledger.collectedUsd)}
                </p>
                <p className="text-xs text-[#585E59] tabular-nums">{ledger.paidCount} settled</p>
              </div>
              <div className="px-4">
                <p className="text-xs text-[#585E59]">Pending</p>
                <p className="mt-1 font-mono text-lg font-semibold text-[#B45309] tabular-nums">
                  {formatCurrency(ledger.pendingUsd)}
                </p>
                <p className="text-xs text-[#585E59] tabular-nums">{ledger.pendingCount} awaiting</p>
              </div>
              <div className="pl-4">
                <p className="text-xs text-[#585E59]">Overdue</p>
                <p className="mt-1 font-mono text-lg font-semibold text-[#B91C1C] tabular-nums">
                  {formatCurrency(ledger.overdueUsd)}
                </p>
                <p className="text-xs text-[#585E59] tabular-nums">{ledger.overdueCount} past due</p>
              </div>
            </div>
          </section>

          {/* Ledger Breakdown Table */}
          <section className="overflow-hidden rounded-2xl border border-[#E4E3DC] bg-white">
            <div className="border-b border-[#E4E3DC] px-6 py-4">
              <h2 className="font-display text-lg font-semibold text-[#181B18]">
                Per-Person Bus Breakdown
              </h2>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E4E3DC] bg-[#FAFAF7] text-xs font-medium text-[#585E59]">
                    <th className="px-6 py-3">Passenger</th>
                    <th className="px-4 py-3 text-right">Outbound</th>
                    {trip.returnLeg?.enabled && <th className="px-4 py-3 text-right">Return</th>}
                    <th className="px-4 py-3 text-right">Extra Bags</th>
                    <th className="px-4 py-3">Add-Ons</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="no-print px-6 py-3 text-right">Checkout / Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E3DC]">
                  {trip.passengers.map((p) => {
                    const bd = ledger.breakdowns[p.id];
                    const rec = trip.payments.find((r) => r.passengerId === p.id);
                    const status = rec?.status ?? 'pending';

                    return (
                      <tr key={p.id} className="hover:bg-[#FAFAF7]/70">
                        <td className="px-6 py-3.5 align-top">
                          <p className="font-medium text-[#181B18]">{p.name}</p>
                          <p className="mt-0.5 font-mono text-xs text-[#585E59]">
                            Out {p.seatId ?? '—'}
                            {trip.returnLeg?.enabled ? ` · Ret ${p.returnSeatId ?? '—'}` : ''}
                          </p>
                        </td>

                        <td className="px-4 py-3.5 text-right align-top font-mono tabular-nums text-[#181B18]">
                          {formatCurrency(bd.baseFareUsd)}
                        </td>

                        {trip.returnLeg?.enabled && (
                          <td className="px-4 py-3.5 text-right align-top font-mono tabular-nums text-[#181B18]">
                            {formatCurrency(bd.returnFareUsd)}
                          </td>
                        )}

                        <td className="px-4 py-3.5 text-right align-top font-mono tabular-nums text-[#585E59]">
                          {bd.extraBagsCount > 0
                            ? `${bd.extraBagsCount} (${formatCurrency(bd.baggageFeeUsd)})`
                            : '—'}
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <div className="flex flex-wrap gap-1.5">
                            {ADD_ON_OPTIONS.filter((o) => o.key !== 'extra_bag').map((opt) => {
                              const active = p.addOns.includes(opt.key);
                              return (
                                <button
                                  key={opt.key}
                                  type="button"
                                  disabled={status === 'paid'}
                                  onClick={() => toggleAddOn(p, opt.key)}
                                  className={`min-h-[28px] rounded-md border px-2 text-[11px] transition-colors disabled:cursor-default disabled:opacity-75 whitespace-nowrap ${
                                    active
                                      ? 'border-[#0F5C4D] bg-[#E7F2EE] font-medium text-[#0F5C4D]'
                                      : 'border-[#E4E3DC] bg-white text-[#585E59]'
                                  }`}
                                >
                                  {opt.label} ({formatCurrency(opt.priceUsd)})
                                </button>
                              );
                            })}
                          </div>
                        </td>

                        <td className="px-4 py-3.5 text-right align-top font-mono font-semibold tabular-nums text-[#181B18]">
                          {formatCurrency(bd.totalUsd)}
                        </td>

                        <td className="px-4 py-3.5 align-top">
                          <span className={`text-xs ${paymentStatusClass(status)}`}>
                            {formatPaymentStatusLabel(status)}
                          </span>
                          {rec?.methodLabel && rec.status === 'paid' && (
                            <p className="mt-0.5 text-xs text-[#585E59]">{rec.methodLabel}</p>
                          )}
                        </td>

                        <td className="no-print px-6 py-3.5 text-right align-top">
                          {status === 'paid' ? (
                            <button
                              type="button"
                              onClick={() =>
                                setReceiptModal({
                                  receiptNumber: rec?.receiptNumber ?? 'SB-RCT-00000',
                                  payerLabel: p.name,
                                  amountUsd: bd.totalUsd,
                                  methodLabel: rec?.methodLabel ?? 'Card',
                                  paidAt: rec?.paidAt
                                    ? new Date(rec.paidAt).toLocaleString('en-US', {
                                        month: 'short',
                                        day: 'numeric',
                                        year: 'numeric',
                                        hour: 'numeric',
                                        minute: '2-digit',
                                      })
                                    : 'Confirmed',
                                })
                              }
                              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9]"
                            >
                              <ReceiptText className="h-3.5 w-3.5" />
                              Receipt
                            </button>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-2">
                              {role === 'organizer' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onMarkStatus(p.id, status === 'overdue' ? 'pending' : 'overdue')
                                  }
                                  className="min-h-[34px] rounded-lg border border-[#E4E3DC] px-2.5 text-xs text-[#585E59] hover:bg-[#EFEFE9] whitespace-nowrap"
                                >
                                  {status === 'overdue' ? 'Pending' : 'Overdue'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setCheckoutTarget({
                                    mode: 'passenger',
                                    passenger: p,
                                    amountUsd: bd.totalUsd,
                                  })
                                }
                                className="min-h-[34px] rounded-lg bg-[#0F5C4D] px-3.5 text-xs font-medium text-white hover:bg-[#0B463A] whitespace-nowrap"
                              >
                                Pay {formatCurrency(bd.totalUsd)}
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Checkout Modal */}
      {checkoutTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181B18]/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E4E3DC] bg-white p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[#181B18]">
                Complete Simulated Checkout
              </h3>
              <button
                type="button"
                onClick={() => setCheckoutTarget(null)}
                className="rounded-lg p-1.5 text-[#585E59] hover:bg-[#EFEFE9]"
                aria-label="Close checkout"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitCheckout} className="mt-5 space-y-4">
              <div className="rounded-xl bg-[#FAFAF7] p-4">
                <p className="text-xs text-[#585E59]">Paying For</p>
                <p className="mt-0.5 text-sm font-medium text-[#181B18]">
                  {checkoutTarget.mode === 'all_remaining'
                    ? 'All remaining unpaid group balances'
                    : checkoutTarget.passenger?.name}
                </p>
                <p className="mt-2 font-mono text-2xl font-semibold text-[#0F5C4D] tabular-nums">
                  {formatCurrency(checkoutTarget.amountUsd)}
                </p>
              </div>
              <div>
                <label htmlFor="payment-method" className="block text-xs font-medium text-[#181B18]">
                  Payment Method
                </label>
                <select
                  id="payment-method"
                  value={methodLabel}
                  onChange={(e) => setMethodLabel(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                >
                  {CHECKOUT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCheckoutTarget(null)}
                  className="min-h-[40px] rounded-lg border border-[#E4E3DC] px-4 text-xs font-medium text-[#181B18]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[40px] rounded-lg bg-[#0F5C4D] px-5 text-xs font-medium text-white hover:bg-[#0B463A]"
                >
                  {busy ? 'Processing…' : 'Confirm Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receipt Modal */}
      {receiptModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#181B18]/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E4E3DC] bg-white p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-semibold text-[#181B18]">Payment Receipt</h3>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="rounded-lg p-1.5 text-[#585E59] hover:bg-[#EFEFE9]"
                aria-label="Close receipt"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 border-t border-dashed border-[#D4D3CA] pt-4 text-sm">
              <div className="flex justify-between">
                <span className="text-[#585E59]">Receipt No.</span>
                <span className="font-mono font-medium text-[#181B18]">{receiptModal.receiptNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#585E59]">Covered</span>
                <span className="text-[#181B18]">{receiptModal.payerLabel}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#585E59]">Method</span>
                <span className="text-[#181B18]">{receiptModal.methodLabel}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#585E59]">Paid At</span>
                <span className="font-mono text-xs text-[#181B18]">{receiptModal.paidAt}</span>
              </div>
              <div className="flex justify-between border-t border-[#E4E3DC] pt-3">
                <span className="font-medium text-[#181B18]">Amount Paid</span>
                <span className="font-mono text-lg font-semibold text-[#15803D] tabular-nums">
                  {formatCurrency(receiptModal.amountUsd)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setReceiptModal(null)}
              className="mt-6 min-h-[40px] w-full rounded-lg bg-[#0F5C4D] text-xs font-medium text-white"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
