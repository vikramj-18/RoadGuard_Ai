# ROADGUARD AI — Predict. Prevent. Protect.

Autonomous Multi-Agent Predictive Road Safety Intelligence Ecosystem built with React, TypeScript, Vite, Tailwind CSS, Express, Firebase (Firestore & Google Auth), Leaflet/OpenStreetMap, Recharts, and the Gemini Interactions API (`@google/genai`).

## Architecture Overview

- **Frontend (`src/`)**: 14 modular workspaces (Command Centre, Live Traffic, Geospatial Risk Map, Behaviour Intelligence, Collision Prediction, Road Risk Engine, Pedestrian Safety, Digital Twin Simulator, Emergency Response, Incident Management, Analytics & Reports, AI Agent Observatory, Data Management, Admin & Settings).
- **Backend (`server.ts`, `server/`)**:
  - `server/auth.ts`: Cryptographic RS256 Firebase ID token verification using Google public certificates.
  - `server/math.ts`: Mathematical TTC/CPA trajectory solver, missing-data-aware weighted dynamic road risk engine (0–100), Haversine distance, and kinematic fallback traffic simulator (Greenshields density-speed + Webster delay).
  - `server/agents.ts`: Server-side multi-agent coordinator calling `@google/genai` (`ai.interactions.create`, model `gemini-helium`, structured JSON schemas) for Traffic Perception, Behaviour Intelligence, Collision Prediction, Road Risk, Vulnerable Road User, Emergency Coordination, Digital Twin Simulation, and grounded workspace Q&A.
  - `server/external.ts`: Live integrations for Open-Meteo weather, OpenStreetMap Overpass hospital discovery, OSRM driving routes, and honest `/api/health` integration status reporting.
- **Persistence & Security**: Firebase Firestore with hardened `firestore.rules` (Eight Pillars: strict schema validation, RBAC role enforcement, PII isolation, server timestamp checks, immutable audit logs).

## External Service Dependencies

| Service | Configuration | Notes |
| --- | --- | --- |
| Gemini API | `GEMINI_API_KEY` (server-side secret) | Powers multi-agent reasoning, frame perception, and grounded Q&A. Never exposed to the browser. |
| Open-Meteo Weather | None required | Live weather & visibility enrichment per corridor. |
| OpenStreetMap Overpass | None required | Queries real nearby hospital facilities around incidents. |
| OSRM Routing | None required | Driving route distance/ETA with clearly labeled Haversine fallback if unreachable. |
| SUMO Traffic Simulator | `SUMO_HOME` (optional binary) | Uses transparent kinematic fallback simulation when SUMO is absent. |
| OpenCV / YOLO Sidecar | `CV_SERVICE_URL` (optional) | Real-time RTSP tracking requires an external CV worker; static frames use Gemini multimodal inspection. |

## Scripts

- `npm run dev` — Starts Express + Vite dev server on port 3000.
- `npm run build` — Builds Vite client bundle and compiles `server.ts` to `server.js`.
- `npm start` — Runs production Node server (`server.js`).
- `npm run lint` — Runs TypeScript type-checking (`tsc --noEmit`).
