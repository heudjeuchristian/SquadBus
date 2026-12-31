import { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  CalendarPlus,
  Check,
  Copy,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AIAssistantProposal,
  BusLayout,
  GroupTrip,
  ItineraryItem,
  Route,
  SeatSwapSuggestion,
} from '../../shared/types.ts';
import { getArrivalTime } from '../../shared/pricing.ts';

interface AssistantViewProps {
  trip: GroupTrip;
  route: Route;
  layout: BusLayout;
  proposals: AIAssistantProposal[];
  onAsk: (prompt: string) => Promise<void>;
  onApplySeatSwaps: (proposalId: string, swaps: SeatSwapSuggestion[]) => Promise<void>;
  onApplyItinerary: (proposalId: string, items: ItineraryItem[]) => Promise<void>;
  onLogReminderDraft: (
    proposalId: string,
    draft: { subject: string; recipientNames: string[]; message: string }
  ) => Promise<void>;
  onDismissProposal: (proposalId: string) => void;
  onCopyText: (text: string, label: string) => void;
}

export function AssistantView({
  trip,
  route,
  layout,
  proposals,
  onAsk,
  onApplySeatSwaps,
  onApplyItinerary,
  onLogReminderDraft,
  onDismissProposal,
  onCopyText,
}: AssistantViewProps) {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applyingId, setApplyingId] = useState<string | null>(null);

  const arrivalTime = getArrivalTime(route, trip.departureId);

  const starterPrompts =
    trip.id === 'trip-tahoe-crew'
      ? [
          'Sarah and her two kids need to sit together near the front',
          "Who still hasn't paid? Draft a friendly group reminder",
          `Plan a weekend itinerary around our ${arrivalTime} arrival in ${route.destination}`,
          'Summarize dietary allergies, accessibility notes, and total bags',
        ]
      : [
          'Which seats are still open together for 2–3 friends near the front?',
          "Who still hasn't paid? Draft a friendly group reminder",
          `Plan a relaxed day itinerary starting when we arrive at ${arrivalTime}`,
          'Summarize pickup stop headcounts and dietary notes',
        ];

  async function submitPrompt(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setError(null);
    setLoading(true);
    try {
      await onAsk(trimmed);
      setPrompt('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach the trip assistant.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-8 pb-12">
      <div>
        <p className="text-xs text-[#585E59]">
          {trip.name} · {route.title} · {layout.name}
        </p>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-[#181B18]">
          AI Trip Assistant
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-[#585E59]">
          Ask in plain English about seating, unpaid balances, pickup stops, or weekend plans. Preview every action before applying, copying, or logging to nudge history.
        </p>
      </div>

      <section className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitPrompt(prompt);
          }}
          className="space-y-4"
        >
          <label htmlFor="assistant-prompt" className="block text-sm font-medium text-[#181B18]">
            Ask about this trip
          </label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              id="assistant-prompt"
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder='e.g. "Sarah and her two kids need to sit together near the front"'
              disabled={loading}
              className="min-h-[46px] flex-1 rounded-xl border border-[#E4E3DC] bg-[#FAFAF7] px-4 text-sm text-[#181B18] focus:border-[#0F5C4D] focus:bg-white focus:outline-none disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={loading || !prompt.trim()}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#0F5C4D] px-6 text-sm font-medium text-white hover:bg-[#0B463A] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              {loading ? 'Thinking…' : 'Ask Assistant'}
            </button>
          </div>
        </form>

        <div className="mt-4 space-y-2">
          <p className="text-xs text-[#585E59]">Quick prompts for {trip.name}</p>
          <div className="flex flex-wrap gap-2">
            {starterPrompts.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                disabled={loading}
                onClick={() => void submitPrompt(suggestion)}
                className="min-h-[36px] rounded-lg border border-[#E4E3DC] bg-white px-3 py-1.5 text-left text-xs text-[#181B18] hover:border-[#0F5C4D]/50 hover:bg-[#E7F2EE]/50 disabled:opacity-50"
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#B91C1C]/30 bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {loading && (
        <div className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
          <div className="flex items-center gap-2 text-sm text-[#0F5C4D]">
            <Sparkles className="h-4 w-4 animate-spin" />
            Analyzing seat map, manifest, and payment ledger…
          </div>
        </div>
      )}

      {proposals.length === 0 && !loading ? (
        <div className="rounded-2xl border border-[#E4E3DC] bg-white px-6 py-12 text-center">
          <p className="font-display text-lg font-semibold text-[#181B18]">
            Ready to help coordinate {trip.name}
          </p>
          <p className="mx-auto mt-1 max-w-md text-sm text-[#585E59]">
            Pick a quick prompt above or type your own question to generate reviewable seat swaps, reminder drafts, or itinerary suggestions.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {proposals.map((prop) => (
            <article key={prop.id} className="overflow-hidden rounded-2xl border border-[#E4E3DC] bg-white">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E3DC] bg-[#FAFAF7] px-6 py-4">
                <div>
                  <p className="text-xs text-[#585E59]">Prompt: &ldquo;{prop.prompt}&rdquo;</p>
                  <p className="mt-1 text-xs font-medium text-[#0F5C4D]">
                    {prop.kind === 'seat_swap'
                      ? 'Seat Arrangement Preview'
                      : prop.kind === 'reminder'
                        ? 'Payment Reminder Draft'
                        : prop.kind === 'itinerary'
                          ? 'Suggested Itinerary'
                          : 'Trip Summary'}
                    {prop.applied ? ' · Saved' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDismissProposal(prop.id)}
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E4E3DC] bg-white px-3 text-xs text-[#585E59]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Dismiss
                </button>
              </div>

              <div className="space-y-5 p-6">
                <p className="text-base leading-relaxed text-[#181B18]">{prop.summary}</p>

                {prop.details.length > 0 && (
                  <ul className="space-y-1.5 text-sm text-[#585E59]">
                    {prop.details.map((line, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#0F5C4D]" aria-hidden="true" />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {prop.seatSwaps.length > 0 && (
                  <div className="space-y-3 rounded-xl border border-[#E4E3DC] bg-[#FAFAF7] p-4">
                    <p className="text-xs font-semibold text-[#181B18]">Proposed Seat Moves</p>
                    <div className="divide-y divide-[#E4E3DC]">
                      {prop.seatSwaps.map((sw, idx) => (
                        <div key={`${sw.passengerId}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                          <div>
                            <span className="font-medium text-[#181B18]">{sw.passengerName}</span>
                            <p className="text-xs text-[#585E59]">{sw.reason}</p>
                          </div>
                          <div className="inline-flex items-center gap-2 font-mono text-xs font-semibold tabular-nums">
                            <span className="text-[#585E59]">{sw.fromSeatId || 'Open'}</span>
                            <ArrowRight className="h-3.5 w-3.5 text-[#0F5C4D]" />
                            <span className="text-[#0F5C4D]">Seat {sw.toSeatId}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        disabled={Boolean(prop.applied) || applyingId === prop.id}
                        onClick={async () => {
                          setApplyingId(prop.id);
                          try {
                            await onApplySeatSwaps(prop.id, prop.seatSwaps);
                          } finally {
                            setApplyingId(null);
                          }
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white disabled:opacity-55"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {prop.applied ? 'Applied' : 'Apply Seat Moves'}
                      </button>
                    </div>
                  </div>
                )}

                {prop.reminderDraft && (
                  <div className="space-y-3 rounded-xl border border-[#E4E3DC] bg-[#FAFAF7] p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-xs font-semibold text-[#181B18]">
                        Subject: {prop.reminderDraft.subject}
                      </p>
                      {prop.reminderDraft.recipientNames.length > 0 && (
                        <p className="text-xs text-[#585E59]">
                          To: {prop.reminderDraft.recipientNames.join(', ')}
                        </p>
                      )}
                    </div>
                    <p className="whitespace-pre-line rounded-lg border border-[#E4E3DC] bg-white p-3.5 text-sm leading-relaxed text-[#181B18]">
                      {prop.reminderDraft.message}
                    </p>
                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onCopyText(
                            `${prop.reminderDraft!.subject}\n\n${prop.reminderDraft!.message}`,
                            'Reminder draft copied.'
                          )
                        }
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#E4E3DC] bg-white px-3.5 text-xs font-medium text-[#181B18]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy Message
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(prop.applied) || applyingId === prop.id}
                        onClick={async () => {
                          setApplyingId(prop.id);
                          try {
                            await onLogReminderDraft(prop.id, prop.reminderDraft!);
                          } finally {
                            setApplyingId(null);
                          }
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white disabled:opacity-55"
                      >
                        <Bell className="h-3.5 w-3.5" />
                        {prop.applied ? 'Logged to Nudge History' : 'Log to Nudge History'}
                      </button>
                    </div>
                  </div>
                )}

                {prop.itineraryItems.length > 0 && (
                  <div className="space-y-3 rounded-xl border border-[#E4E3DC] bg-[#FAFAF7] p-4">
                    <p className="text-xs font-semibold text-[#181B18]">Suggested Itinerary Stops</p>
                    <div className="divide-y divide-[#E4E3DC]">
                      {prop.itineraryItems.map((it) => (
                        <div key={it.id} className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-12">
                          <span className="font-mono text-xs font-medium text-[#0F5C4D] sm:col-span-3">
                            {it.time}
                          </span>
                          <div className="sm:col-span-9">
                            <p className="text-sm font-medium text-[#181B18]">{it.title}</p>
                            {it.notes && <p className="text-xs text-[#585E59]">{it.notes}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={Boolean(prop.applied) || applyingId === prop.id}
                        onClick={async () => {
                          setApplyingId(prop.id);
                          try {
                            await onApplyItinerary(prop.id, prop.itineraryItems);
                          } finally {
                            setApplyingId(null);
                          }
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white disabled:opacity-55"
                      >
                        <CalendarPlus className="h-3.5 w-3.5" />
                        {prop.applied ? 'Added to Trip' : 'Add to Trip Itinerary'}
                      </button>
                    </div>
                  </div>
                )}

                {prop.followUpSuggestions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[#E4E3DC] pt-4">
                    <span className="text-xs text-[#585E59]">Next:</span>
                    {prop.followUpSuggestions.map((f) => (
                      <button
                        key={f}
                        type="button"
                        disabled={loading}
                        onClick={() => void submitPrompt(f)}
                        className="rounded-md bg-[#EFEFE9] px-2.5 py-1 text-xs text-[#181B18] hover:bg-[#E4E3DC]"
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
