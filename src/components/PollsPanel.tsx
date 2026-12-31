import { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { GroupPoll, GroupTrip, Route } from '../../shared/types.ts';

interface PollsPanelProps {
  trip: GroupTrip;
  route: Route;
  role: 'organizer' | 'guest';
  onCreatePoll: (payload: {
    question: string;
    kind: 'departure' | 'pickup' | 'custom';
    options: Array<{ label: string; sublabel?: string; linkedDepartureId?: string }>;
  }) => Promise<void>;
  onVote: (pollId: string, optionId: string, voterName: string) => Promise<void>;
  onClosePoll: (pollId: string, applyWinner: boolean) => Promise<void>;
}

export function PollsPanel({
  trip,
  route,
  role,
  onCreatePoll,
  onVote,
  onClosePoll,
}: PollsPanelProps) {
  const [voterName, setVoterName] = useState(trip.passengers[0]?.name ?? 'Guest');
  const [showNew, setShowNew] = useState(false);
  const [kind, setKind] = useState<'departure' | 'custom'>('departure');
  const [question, setQuestion] = useState('Which departure time works best?');
  const [customOptions, setCustomOptions] = useState(['Option A', 'Option B']);
  const [busy, setBusy] = useState(false);

  async function submitCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const options =
        kind === 'departure'
          ? route.departures.map((d) => ({
              label: d.label,
              sublabel: `Bus ${d.busNumber}`,
              linkedDepartureId: d.id,
            }))
          : customOptions
              .map((label) => label.trim())
              .filter(Boolean)
              .map((label) => ({ label }));
      if (options.length < 2) return;
      await onCreatePoll({ question: question.trim(), kind, options });
      setShowNew(false);
      setCustomOptions(['Option A', 'Option B']);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-[#E4E3DC] bg-white p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#181B18]">
            Group Polls &amp; Departure Voting
          </h2>
          <p className="mt-0.5 text-xs text-[#585E59]">
            Let everyone vote on departure times or trip decisions before locking in the bus.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs text-[#585E59]">
            <label htmlFor="poll-voter">Voting as:</label>
            <select
              id="poll-voter"
              value={voterName}
              onChange={(e) => setVoterName(e.target.value)}
              className="min-h-[36px] rounded-lg border border-[#E4E3DC] bg-[#FAFAF7] px-2.5 text-xs font-medium text-[#181B18]"
            >
              {trip.passengers.map((p) => (
                <option key={p.id} value={p.name}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          {role === 'organizer' && (
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#0F5C4D] px-3.5 text-xs font-medium text-white hover:bg-[#0B463A] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              New Poll
            </button>
          )}
        </div>
      </div>

      {showNew && (
        <form onSubmit={submitCreate} className="space-y-4 rounded-2xl border border-[#E4E3DC] bg-[#FAFAF7] p-6">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-[#181B18]">Create a Group Poll</h3>
            <button
              type="button"
              onClick={() => setShowNew(false)}
              className="rounded p-1 text-[#585E59] hover:bg-[#EFEFE9]"
              aria-label="Close poll form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="inline-flex rounded-lg bg-[#E9E8E1] p-1">
            <button
              type="button"
              onClick={() => {
                setKind('departure');
                setQuestion('Which departure time works best?');
              }}
              className={`min-h-[32px] rounded-md px-3 text-xs font-medium ${
                kind === 'departure' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
              }`}
            >
              Departure Time Poll
            </button>
            <button
              type="button"
              onClick={() => {
                setKind('custom');
                setQuestion('');
              }}
              className={`min-h-[32px] rounded-md px-3 text-xs font-medium ${
                kind === 'custom' ? 'bg-white text-[#181B18] shadow-xs' : 'text-[#585E59]'
              }`}
            >
              Custom Poll
            </button>
          </div>

          <div>
            <label htmlFor="new-poll-q" className="block text-xs font-medium text-[#181B18]">
              Question
            </label>
            <input
              id="new-poll-q"
              type="text"
              required
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="e.g. Where should we grab lunch on arrival?"
              className="mt-1 min-h-[40px] w-full rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
            />
          </div>

          {kind === 'departure' ? (
            <p className="text-xs text-[#585E59]">
              Automatically includes all {route.departures.length} route departures ({route.departures.map((d) => d.label.split(' ').slice(0, 2).join(' ')).join(', ')}). Closing lets you apply the winning bus directly.
            </p>
          ) : (
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#181B18]">Options</p>
              {customOptions.map((val, idx) => (
                <div key={idx} className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={val}
                    onChange={(e) =>
                      setCustomOptions((prev) =>
                        prev.map((item, i) => (i === idx ? e.target.value : item))
                      )
                    }
                    className="min-h-[38px] flex-1 rounded-lg border border-[#E4E3DC] bg-white px-3 text-sm"
                  />
                  {customOptions.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setCustomOptions((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-lg border border-[#E4E3DC] px-2.5 text-xs text-[#585E59]"
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
              {customOptions.length < 5 && (
                <button
                  type="button"
                  onClick={() => setCustomOptions((prev) => [...prev, ''])}
                  className="text-xs font-medium text-[#0F5C4D] hover:underline"
                >
                  + Add option
                </button>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNew(false)}
              className="min-h-[38px] rounded-lg border border-[#E4E3DC] bg-white px-4 text-xs font-medium text-[#181B18]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[38px] rounded-lg bg-[#0F5C4D] px-4 text-xs font-medium text-white hover:bg-[#0B463A]"
            >
              Launch Poll
            </button>
          </div>
        </form>
      )}

      {trip.polls.length === 0 ? (
        <div className="rounded-2xl border border-[#E4E3DC] bg-white px-6 py-10 text-center">
          <p className="font-display text-base font-semibold text-[#181B18]">No polls yet</p>
          <p className="mt-1 text-sm text-[#585E59]">
            Create a departure-time or custom poll so your group can decide together.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {trip.polls.map((poll: GroupPoll) => {
            const totalVotes = poll.options.reduce((sum, o) => sum + o.votes.length, 0);
            const hasDepartureLink = poll.options.some((o) => Boolean(o.linkedDepartureId));
            return (
              <article key={poll.id} className="rounded-2xl border border-[#E4E3DC] bg-white p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-[#585E59]">
                      {poll.status === 'open' ? 'Open for voting' : 'Closed'} ·{' '}
                      <span className="font-mono tabular-nums">{totalVotes}</span> vote
                      {totalVotes === 1 ? '' : 's'}
                    </p>
                    <h3 className="mt-1 font-display text-lg font-semibold text-[#181B18]">
                      {poll.question}
                    </h3>
                  </div>

                  {role === 'organizer' && poll.status === 'open' && (
                    <div className="flex flex-wrap gap-2">
                      {hasDepartureLink && (
                        <button
                          type="button"
                          onClick={() => void onClosePoll(poll.id, true)}
                          className="min-h-[34px] rounded-lg bg-[#0F5C4D] px-3 text-xs font-medium text-white hover:bg-[#0B463A]"
                        >
                          Close &amp; Apply Winner
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void onClosePoll(poll.id, false)}
                        className="min-h-[34px] rounded-lg border border-[#E4E3DC] px-3 text-xs font-medium text-[#181B18] hover:bg-[#EFEFE9]"
                      >
                        Close Poll
                      </button>
                    </div>
                  )}
                </div>

                <div className="mt-5 space-y-3">
                  {poll.options.map((opt) => {
                    const pct = totalVotes > 0 ? Math.round((opt.votes.length / totalVotes) * 100) : 0;
                    const votedByMe = opt.votes.includes(voterName);
                    const isWinner = poll.status === 'closed' && poll.winningOptionId === opt.id;

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={poll.status !== 'open'}
                        onClick={() => void onVote(poll.id, opt.id, voterName)}
                        className={`relative block w-full overflow-hidden rounded-xl border p-3.5 text-left transition-colors disabled:cursor-default ${
                          votedByMe || isWinner
                            ? 'border-[#0F5C4D] bg-[#F3F8F6]'
                            : 'border-[#E4E3DC] bg-white hover:border-[#0F5C4D]/50'
                        }`}
                      >
                        <div
                          className="absolute inset-y-0 left-0 bg-[#0F5C4D]/8 transition-all"
                          style={{ width: `${pct}%` }}
                          aria-hidden="true"
                        />
                        <div className="relative flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="inline-flex items-center gap-1.5 text-sm font-medium text-[#181B18]">
                              {(votedByMe || isWinner) && (
                                <Check className="h-3.5 w-3.5 text-[#0F5C4D]" />
                              )}
                              {opt.label}
                              {isWinner && (
                                <span className="text-xs font-normal text-[#0F5C4D]">· Winner</span>
                              )}
                            </p>
                            {opt.sublabel && (
                              <p className="mt-0.5 text-xs text-[#585E59]">{opt.sublabel}</p>
                            )}
                            {opt.votes.length > 0 && (
                              <p className="mt-1 text-xs text-[#585E59]">
                                {opt.votes.join(', ')}
                              </p>
                            )}
                          </div>
                          <span className="font-mono text-sm font-semibold text-[#181B18] tabular-nums">
                            {opt.votes.length} ({pct}%)
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
