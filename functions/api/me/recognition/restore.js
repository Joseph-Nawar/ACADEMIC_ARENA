import { count, studentRpc } from "../../../lib/wins-v3.js";

export const onRequestPost = ({ request, env }) => studentRpc(request, env, {
  mutation: true, rpc: "restore_my_earlier_celebrations", map: (data) => ({ restored: count(data) }),
});
