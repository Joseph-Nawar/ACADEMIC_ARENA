import { anonymousAuthClient } from "../../lib/provider.js";
import { jsonResponse } from "../../lib/response.js";

const campusOff = { notifications: false, achievementNotifications: false, autoCelebrations: false, celebrationPopups: false, homeWinsPreview: false, engagementMetrics: false, composerV2: false, staffRecognition: false };

// Non-sensitive rollout switches set by the database owner. Any failure
// reports every student feature as off.
export async function onRequestGet({ env }) {
  const off = { studentSignIn: false, avatarPersonalization: false, welcomeDialog: false, characterStudioV2: false, campusWins: campusOff };
  try {
    const client = anonymousAuthClient(env);
    let { data, error } = await client.rpc("public_feature_state_v2");
    if (error?.code === "PGRST202") ({ data, error } = await client.rpc("public_feature_state"));
    const row = Array.isArray(data) ? data[0] : data;
    if (error || !row) return jsonResponse(off);
    let campusWins = campusOff;
    let v3 = await client.rpc("public_feature_state_v4");
    if (v3.error?.code === "PGRST202") v3 = await client.rpc("public_feature_state_v3");
    const flags = Array.isArray(v3.data) ? v3.data[0] : v3.data;
    if (!v3.error && flags) {
      campusWins = {
        notifications: flags.notifications === true,
        achievementNotifications: flags.achievement_notifications === true,
        autoCelebrations: flags.auto_celebrations === true,
        celebrationPopups: flags.celebration_popups === true,
        homeWinsPreview: flags.home_wins_preview === true,
        engagementMetrics: flags.engagement_metrics === true,
        composerV2: flags.wins_composer_v2 === true,
        staffRecognition: flags.staff_recognition === true,
      };
    }
    return jsonResponse({
      studentSignIn: row.student_sign_in === true,
      avatarPersonalization: row.avatar_personalization === true,
      welcomeDialog: row.welcome_dialog === true,
      characterStudioV2: row.character_studio_v2 === true,
      campusWins,
    });
  } catch {
    return jsonResponse(off);
  }
}
