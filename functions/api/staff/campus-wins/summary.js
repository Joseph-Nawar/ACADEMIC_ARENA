import { count, first, iso, staffRpc } from "../../../lib/wins-v3.js";

// Queue health for the moderator: how many are waiting, how long the oldest has waited, recent turnaround.
export const onRequestGet = ({ request, env }) => staffRpc(request, env, {
  permission: "campus_wins.moderate", mutation: false, rpc: "campus_win_moderation_summary",
  map: (data) => {
    const row = first(data) || {};
    const median = Number(row.median_turnaround_hours);
    return {
      pending: count(row.pending), oldestPendingAt: iso(row.oldest_pending_at), decided7d: count(row.decided_7d),
      medianTurnaroundHours: row.median_turnaround_hours === null || row.median_turnaround_hours === undefined || !Number.isFinite(median) ? null : Math.max(0, median),
    };
  },
});
