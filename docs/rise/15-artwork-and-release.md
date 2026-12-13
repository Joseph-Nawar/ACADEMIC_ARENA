# Artwork inventory and release readiness

## Artwork

All season artwork is **original, drawn in code, and provisional**. None is approved for production. Manifest with
sources, sizes, hashes and fallbacks: `assets/rise/manifest.json`. Rules and replacement specification:
[12-ascent-design-system.md](12-ascent-design-system.md). Replacing a file changes no ownership.

| Delivered (provisional) | Count |
|---|---|
| Circuit zones (training grounds, relay stadium, night district, ridgeline, summit) | 5, two sizes |
| Scenes (warm-up default, Night Laps, Sunrise Stadium, The Summit) | 4, two sizes |
| Marks (insignia, Spark Crest, Ridgeline Crest, Relay Frame, Velocity, champion banner) | 6 SVG |
| Titles (Kickoff, Showing Up) | text |
| Characters | the existing 24 renders, unchanged |

| Outstanding | Why |
|---|---|
| Commissioned or approved painted art for the zones, scenes and marks | Code-drawn flat art is below the finish of the 3D characters |
| Grounding the character in each scene (contact shadow, matched light) | Needs final scene art |
| Small-size drawings of the two crests and the frame | Detail is lost below about 48 px |
| Sound | Not in scope |
| Owner approval per reward (`operator_approve_rise_artwork`) | 0 of 10 |

## Institutional approvals and blockers

Everything in [09-open-questions.md](09-open-questions.md) is still open. Real seasons cannot open without: written
authorisation to process attendance, a student notice, an approved progression policy, an agreed export and opaque
student reference, a retention period ([13-retention.md](13-retention.md)) and artwork approval.

## Batch 4: release readiness

1. Owner play-through of the local candidate; visual direction accepted or revised.
2. Final artwork, or an explicit decision to ship the provisional art to a fictional-data staging run.
3. Real Safari (iPhone) and Android device pass, and a screen-reader pass.
4. Draft pull request; CI, including WebKit on Linux, green; security review of the four Rise APIs and six migrations.
5. Encrypted backup and restore rehearsal of hosted **staging**, then migrations with every switch off.
6. Staging acceptance with fictional accounts, switch by switch, then all switches off again.
7. Free-tier check: database size after a full-size fictional season, function request counts.
8. Production only after the institution's approvals and the owner's explicit go-ahead.
