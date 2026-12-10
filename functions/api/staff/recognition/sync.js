import { count, staffRpc } from "../../../lib/wins-v3.js";

export const onRequestPost = ({ request, env }) => staffRpc(request, env, {
  mutation: true, rpc: "run_recognition_sync",
  map: (data) => ({ result: { busy: data?.busy === true, examined: count(data?.examined), recorded: count(data?.recorded), failed: count(data?.failed), stalled: count(data?.stalled) } }),
});
