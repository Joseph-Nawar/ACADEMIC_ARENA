import { count, first, iso, studentRpc } from "../../lib/wins-v3.js";

// What the composer needs to be honest before a student types: limits, use, and when they can share next.
export const onRequestGet = ({ request, env }) => studentRpc(request, env, {
  mutation: false, rpc: "my_contribution_status",
  map: (data) => {
    const row = first(data) || {};
    if (row.enabled !== true) return { enabled: false };
    return {
      enabled: true,
      daily: { limit: count(row.daily_limit), used: count(row.daily_used) },
      weekly: { limit: count(row.weekly_limit), used: count(row.weekly_used) },
      pending: row.has_pending === true,
      nextAvailableAt: iso(row.next_available_at),
    };
  },
});
