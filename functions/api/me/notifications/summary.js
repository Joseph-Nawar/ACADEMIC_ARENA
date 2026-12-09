import { count, first, iso, studentRpc } from "../../../lib/wins-v3.js";

export const onRequestGet = ({ request, env }) => studentRpc(request, env, {
  mutation: false, rpc: "my_notification_summary",
  map: (data) => {
    const row = first(data) || {};
    return {
      enabled: row.enabled === true, unread: count(row.unread), latestWinAt: iso(row.latest_win_at), winsSeenAt: iso(row.wins_seen_at),
      celebration: row.celebration_id ? { id: row.celebration_id, tier: row.celebration_tier, period: row.celebration_period } : null,
      popups: row.popups === true,
    };
  },
});
