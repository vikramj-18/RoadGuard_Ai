# ROADGUARD AI — Production-Readiness & Security Audit

**Verdict: Not yet production-ready.** Core application code, database rules, authentication guards, exports, error handling, and the production build are hardened and verified, but several critical external dependencies and operational components remain unconfigured or unavailable in this environment.

# Security Summary

- **Authentication & Database Access Control**: All 10 operational backend API routes reject unauthenticated requests with HTTP `401`. Token verification in `server/auth.ts` now enforces a 5-second certificate fetch timeout, refreshes Google signing keys once if an unknown key ID is encountered, safely catches malformed token payloads, and rejects tokens with future issuance timestamps beyond normal clock skew.
- **Tightened Firestore Rules (Deployed)**: Updated and redeployed `firestore.rules` so `incidents` creation requires an editor role (`isEditor()`) instead of any verified member, `auditLogs` creation requires workspace organization access (`hasOrgAccess()`), and updates to `cameraSources` and `behaviourEvents` preserve their original `orgId`.
- **RBAC Admin Safeguards**: In `SettingsView`, role listings are bounded with `limit(50)`, self-demotion of the active Super Admin is blocked, every role update is wrapped in error handling, and role changes write an audit log entry.
- **Safe Error Handling & API Routing**: Added a `trust proxy` setting, a JSON `404` handler for unknown `/api/*` paths, and a global JSON error handler so malformed requests no longer return HTML stack traces or internal file paths.
- **Upload & Outbound Request Hardening**: Staged media uploads in `/api/uploads/media` now derive extensions from a strict MIME allowlist instead of trusting uploaded filenames, sanitize `originalName`, return an honest `storageMode: 'ephemeral_temp'`, and automatically purge files older than 1 hour. Outbound probes for `CV_SERVICE_URL` reject non-`http(s)` values as well as local, loopback, and cloud-metadata addresses.
- **Spreadsheet Export Protection**: Added `src/lib/exportUtils.ts` with formula-neutralizing helpers (`sanitizeCsvCell`, `sanitizeCsvRows`) applied to CSV exports in `IncidentsView` and `AnalyticsReportsView`, plus PDF line wrapping and empty-dataset handling.
- **Input Validation & Error Resilience**: Added coordinate bounds validation (`lat` `-90..90`, `lng` `-180..180`) in incident creation, road risk setup, and CSV imports (plus a 5 MB CSV preview cap and skipped-row reporting), wired browser-side video keyframe extraction for `.mp4`/`.webm` clips in `CollisionPredictionView`, ensured failed Perception Agent calls are logged to the audit trail, fixed Firestore `undefined` writes for optional `visibilityKm`, and wrapped mutations across views in `try/catch` with user-facing error banners.
- **Important Note on Public Client Config**: `firebase-applet-config.json` holds the standard public Firebase Web SDK configuration used by browsers. Continue reviewing and tightening `firestore.rules` before sharing the app broadly.

## PoC Verification

All checks were executed against the rebuilt, restarted server on `http://127.0.0.1:3000`:

1. **Build & Typecheck**:
   - `compile_applet` (`vite build && esbuild server.ts ...`): **Passed**.
   - `lint_applet` (`tsc --noEmit`): **Passed** with zero errors.
   - `bun audit --prod`: **0 vulnerabilities** across 363 production packages.
2. **Live Health Endpoint (`GET /api/health` → HTTP `200`)**:
   - `open_meteo`: `operational`
   - `osrm_routing`: `operational`
   - `overpass_hospitals`: `unavailable` (public Overpass returned HTTP `502`; fallback mirror `overpass.kumi.systems` is attempted on demand)
   - `yolo_opencv`: `unconfigured` (correctly flags the non-URL placeholder in `CV_SERVICE_URL` instead of falsely reporting `operational`)
   - `sumo_sim`: `unavailable` (SUMO binary absent; Greenshields + Webster kinematic fallback active and labeled)
   - `gemini_ai`: `unconfigured` in fresh server state until a live call verifies access (previous live probe against `GEMINI_API_KEY` failed with HTTP `403` requiring billing to be enabled)
3. **API Error Handling & Routing**:
   - `GET /api/nonexistent` → HTTP `404`, `{"error":"API endpoint not found."}`
   - `POST /api/math/ttc` with body `{broken` → HTTP `400`, `{"error":"Malformed JSON request body."}` (no stack trace leaked)
   - `GET /` → HTTP `200`
4. **Authentication Guards (10/10 Protected Routes)**:
   - Without a Bearer token, all 10 routes returned HTTP `401`: `GET /api/weather`, `GET /api/emergency/hospitals`, `POST /api/math/ttc`, `POST /api/math/risk-score`, `POST /api/math/simulate`, `POST /api/emergency/route`, `POST /api/agents/analyze-frame`, `POST /api/agents/orchestrate`, `POST /api/agents/query`, and `POST /api/uploads/media`.
5. **URL & CSV Helper Verification (`npx tsx -e`)**:
   - `validateCvServiceUrl('optional')` → `valid: false`
   - `validateCvServiceUrl('http://169.254.169.254')` → `valid: false`
   - `validateCvServiceUrl('http://localhost:8000')` → `valid: false`
   - `validateCvServiceUrl('https://example.com')` → `valid: true`
   - `sanitizeCsvCell('=SUM(A1:A2)')` → `"'=SUM(A1:A2)"`
   - `sanitizeCsvCell('+cmd')` → `"'+cmd"`
   - `sanitizeCsvCell('Normal corridor')` → `"Normal corridor"`
6. **Rules Deployment**:
   - `firestore.rules` deployed successfully via Firebase Rules deployment.

## External Blockers & Infrastructure Still Needed

1. **Gemini API Billing (`GEMINI_API_KEY`)**: The configured key returned HTTP `403` because free tier access is unavailable for this project. Enable billing on the AI Studio / Google Cloud project or replace `GEMINI_API_KEY` with a billing-enabled key so Perception, Orchestration, and Q&A agents work live.
2. **Computer Vision Sidecar (`CV_SERVICE_URL`)**: Currently holds an invalid placeholder value instead of a real `http(s)` URL. Deploy a dedicated OpenCV/YOLO tracking service for continuous RTSP/high-FPS detection and set its HTTPS URL.
3. **SUMO Simulator (`SUMO_HOME`)**: Currently holds a non-path placeholder and the SUMO binary is not installed. Install SUMO on the backend host (or run a SUMO worker container) if microscopic traffic simulation is required instead of the Greenshields + Webster kinematic model.
4. **Durable Media Storage**: Uploaded media is staged in ephemeral `/tmp/roadguard_uploads` and deleted after 1 hour. Configure Firebase Storage (with security rules) or a GCS/S3 bucket for durable retention.
5. **Automated Test Suite**: The `tests/` directory is empty and `package.json` has no `test` script. Add unit and integration tests for the math engines, orchestrator validation, auth verification, and Firestore rules before CI/CD deployment.
6. **Overpass Reliability & Production Rate Limiting**: Public OpenStreetMap Overpass returned `406`/timeout/`502` during testing; use a commercial Places/Maps API or self-hosted Overpass/PostGIS for production reliability. Replace the in-memory rate limiter with Redis/Memorystore or Cloud Armor for multi-instance deployments, and add server-side role checks where privileged backend actions require them.
