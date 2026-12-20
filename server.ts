import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import multer from 'multer';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { requireAuth } from './server/auth.ts';
import {
  calculateTTCAndCPA,
  calculateDynamicRoadRisk,
  runKinematicSimulation,
} from './server/math.ts';
import {
  getSystemHealth,
  fetchLiveWeather,
  findNearbyHospitals,
  calculateEmergencyRoute,
} from './server/external.ts';
import {
  runPerceptionAgent,
  runCentralOrchestrator,
  queryRoadSafetyData,
} from './server/agents.ts';

const app = express();
app.set('trust proxy', 1);
const PORT = 3000;
const UPLOAD_DIR = path.resolve('/tmp/roadguard_uploads');
const UPLOAD_TTL_MS = 60 * 60 * 1000; // 1 hour cleanup for staged ephemeral files
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// Security headers (no X-Frame-Options because AI Studio preview runs inside an iframe)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.json({ limit: '10mb' }));

// Sliding-window rate limiter with periodic stale-bucket pruning
const rateBucket = new Map<string, number[]>();
setInterval(() => {
  const cutoff = Date.now() - 60_000;
  for (const [key, hits] of rateBucket.entries()) {
    const active = hits.filter((ts) => ts >= cutoff);
    if (active.length === 0) rateBucket.delete(key);
    else rateBucket.set(key, active);
  }
}, 120_000).unref();

// Periodic cleanup of staged upload files
setInterval(() => {
  try {
    const now = Date.now();
    for (const file of fs.readdirSync(UPLOAD_DIR)) {
      const fullPath = path.resolve(UPLOAD_DIR, file);
      if (!fullPath.startsWith(UPLOAD_DIR + path.sep)) continue;
      const stat = fs.statSync(fullPath);
      if (now - stat.mtimeMs > UPLOAD_TTL_MS) {
        fs.unlinkSync(fullPath);
      }
    }
  } catch {
    // Non-fatal background cleanup error
  }
}, 15 * 60_000).unref();

function rateLimit(maxPerMin = 120) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = req.ip || 'unknown';
    const now = Date.now();
    const hits = (rateBucket.get(key) || []).filter((ts) => now - ts < 60_000);
    if (hits.length >= maxPerMin) {
      return res.status(429).json({ error: 'Rate limit exceeded. Please wait a minute and retry.' });
    }
    hits.push(now);
    rateBucket.set(key, hits);
    next();
  };
}
app.use('/api', rateLimit(120));

// Map validated MIME types to safe extensions (never trust client filename extensions)
const MIME_TO_EXT = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm'],
  ['video/quicktime', '.mov'],
  ['text/csv', '.csv'],
  ['application/vnd.ms-excel', '.csv'],
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => {
      const ext = MIME_TO_EXT.get(file.mimetype) || '.bin';
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (MIME_TO_EXT.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
    }
  },
});

// ─── Health & Integration Status ─────────────────────────────────────────────
app.get('/api/health', async (_req, res) => {
  try {
    const health = await getSystemHealth();
    res.json(health);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Health check failed' });
  }
});

// ─── Mathematical Collision / TTC / CPA Engine ───────────────────────────────
const actorSchema = z.object({
  id: z.string().min(1).max(60),
  label: z.string().min(1).max(120),
  x: z.number().finite().min(-10000).max(10000),
  y: z.number().finite().min(-10000).max(10000),
  vx: z.number().finite().min(-100).max(100),
  vy: z.number().finite().min(-100).max(100),
  type: z.enum(['vehicle', 'pedestrian', 'cyclist', 'heavy_vehicle']),
});

app.post('/api/math/ttc', requireAuth, (req, res) => {
  const parsed = z.object({
    actorA: actorSchema,
    actorB: actorSchema,
    collisionRadiusMeters: z.number().min(0.5).max(15).optional(),
    horizonSeconds: z.number().min(2).max(20).optional(),
    calibrated: z.boolean().optional(),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid trajectory parameters', details: parsed.error.flatten() });
  }
  const result = calculateTTCAndCPA(
    parsed.data.actorA,
    parsed.data.actorB,
    parsed.data.collisionRadiusMeters ?? 2.6,
    parsed.data.horizonSeconds ?? 8,
    parsed.data.calibrated ?? true
  );
  res.json(result);
});

// ─── Explainable Dynamic Road Risk Engine ────────────────────────────────────
app.post('/api/math/risk-score', requireAuth, (req, res) => {
  const parsed = z.object({
    factors: z.object({
      historicalIncidentScore: z.number().min(0).max(100).nullable().optional(),
      nearMissFrequency: z.number().min(0).max(500).nullable().optional(),
      trafficVolume: z.number().min(0).max(20000).nullable().optional(),
      weatherSeverity: z.number().min(0).max(100).nullable().optional(),
      roadCharacteristicsRisk: z.number().min(0).max(100).nullable().optional(),
      pedestrianExposure: z.number().min(0).max(100).nullable().optional(),
    }),
    weights: z.object({
      historicalIncidentWeight: z.number().min(0).max(100),
      nearMissWeight: z.number().min(0).max(100),
      trafficDensityWeight: z.number().min(0).max(100),
      weatherVisibilityWeight: z.number().min(0).max(100),
      roadCharacteristicsWeight: z.number().min(0).max(100),
      pedestrianExposureWeight: z.number().min(0).max(100),
    }),
  }).safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid risk scoring inputs', details: parsed.error.flatten() });
  }
  res.json(calculateDynamicRoadRisk(parsed.data.factors, parsed.data.weights));
});

// ─── Digital Twin Simulation Engine ──────────────────────────────────────────
app.post('/api/math/simulate', requireAuth, (req, res) => {
  const parsed = z.object({
    name: z.string().min(1).max(160),
    baselineRiskScore: z.number().min(0).max(100),
    baselineVolumeVehHr: z.number().min(0).max(10000).default(1200),
    trafficVolumePct: z.number().min(10).max(400),
    pedestrianActivityPct: z.number().min(0).max(400),
    speedLimitKmh: z.number().min(10).max(160),
    signalGreenSec: z.number().min(10).max(180),
    roadClosed: z.boolean(),
    hasPedestrianCrossing: z.boolean(),
  }).safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid simulation parameters', details: parsed.error.flatten() });
  }
  res.json(runKinematicSimulation(parsed.data));
});

// ─── Real Weather Integration (Open-Meteo) ───────────────────────────────────
app.get('/api/weather', requireAuth, async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: 'Valid lat (-90..90) and lng (-180..180) query parameters are required.' });
  }
  try {
    const data = await fetchLiveWeather(lat, lng);
    res.json(data);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Weather service unavailable',
      live: false,
    });
  }
});

// ─── Emergency Response: Real Hospitals & OSRM Routing ───────────────────────
app.get('/api/emergency/hospitals', requireAuth, async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const radius = Number(req.query.radius || 8000);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return res.status(400).json({ error: 'Valid lat (-90..90) and lng (-180..180) parameters are required.' });
  }
  const result = await findNearbyHospitals(lat, lng, Number.isFinite(radius) ? radius : 8000);
  res.json(result);
});

app.post('/api/emergency/route', requireAuth, async (req, res) => {
  const parsed = z.object({
    fromLat: z.number().min(-90).max(90),
    fromLng: z.number().min(-180).max(180),
    toLat: z.number().min(-90).max(90),
    toLng: z.number().min(-180).max(180),
  }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid route coordinates.' });
  }
  const route = await calculateEmergencyRoute(
    parsed.data.fromLat,
    parsed.data.fromLng,
    parsed.data.toLat,
    parsed.data.toLng
  );
  res.json(route);
});

// ─── Multi-Agent AI Orchestration Endpoints (Server-Side Gemini) ─────────────
app.post('/api/agents/analyze-frame', requireAuth, async (req, res) => {
  const parsed = z.object({
    imageBase64: z.string().min(20).max(10_000_000),
    mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
    locationLabel: z.string().min(1).max(160),
  }).safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid image analysis payload.' });
  }

  try {
    const cleanBase64 = parsed.data.imageBase64.replace(/^data:image\/[a-z+]+;base64,/, '').trim();
    if (!/^[A-Za-z0-9+/=\s]+$/.test(cleanBase64.slice(0, 200)) || cleanBase64.length < 20) {
      return res.status(400).json({ error: 'Invalid base64 image data.' });
    }
    const result = await runPerceptionAgent(cleanBase64, parsed.data.mimeType, parsed.data.locationLabel);
    if (result.status === 'failed') {
      const code = result.errorMessage?.includes('(403)')
        ? 403
        : result.errorMessage?.includes('(429)')
          ? 429
          : result.errorMessage?.includes('not configured')
            ? 503
            : 502;
      return res.status(code).json(result);
    }
    res.json(result);
  } catch (err) {
    const status = (err as Error & { statusCode?: number }).statusCode || 500;
    res.status(status).json({ error: err instanceof Error ? err.message : 'Frame analysis failed' });
  }
});

app.post('/api/agents/orchestrate', requireAuth, async (req, res) => {
  const parsed = z.object({
    eventContext: z.string().min(3).max(3000),
    locationLabel: z.string().min(1).max(160),
    requestedAgents: z.array(z.string().max(100)).max(10).default([]),
    quantitativeData: z.record(z.string(), z.unknown()).default({}),
  }).safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid orchestration request.' });
  }

  try {
    const result = await runCentralOrchestrator(parsed.data);
    res.json(result);
  } catch (err) {
    const status = (err as Error & { statusCode?: number }).statusCode || 500;
    res.status(status).json({ error: err instanceof Error ? err.message : 'Orchestration failed' });
  }
});

app.post('/api/agents/query', requireAuth, async (req, res) => {
  const parsed = z.object({
    question: z.string().min(2).max(1000),
    contextSnapshot: z.record(z.string(), z.unknown()),
  }).safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid analyst query payload.' });
  }

  try {
    const result = await queryRoadSafetyData(parsed.data.question, parsed.data.contextSnapshot);
    res.json(result);
  } catch (err) {
    const status = (err as Error & { statusCode?: number }).statusCode || 500;
    res.status(status).json({ error: err instanceof Error ? err.message : 'AI query failed' });
  }
});

// ─── Secure File Upload Endpoint ─────────────────────────────────────────────
app.post('/api/uploads/media', requireAuth, (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      const message = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
        ? 'File exceeds maximum allowed size of 25 MB.'
        : err instanceof Error
          ? err.message
          : 'Upload rejected';
      return res.status(400).json({ error: message });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No file provided.' });
    }
    const resolvedPath = path.resolve(req.file.path);
    if (!resolvedPath.startsWith(UPLOAD_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid file destination.' });
    }
    const safeOriginalName = path.basename(req.file.originalname).replace(/[\r\n\t]/g, '').slice(0, 180);
    res.json({
      uploadId: path.basename(resolvedPath),
      originalName: safeOriginalName,
      mimeType: req.file.mimetype,
      sizeBytes: req.file.size,
      storedAt: new Date().toISOString(),
      storageMode: 'ephemeral_temp',
      note: 'File validated and staged temporarily on server (auto-cleaned after 1 hour). Configure durable cloud object storage for production retention.',
    });
  });
});

// Return JSON 404 for any unmatched /api route (before Vite / SPA catch-all)
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Global error handler returning clean JSON instead of HTML stack traces
app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) {
    return next(err);
  }
  const bodyErr = err as { type?: string; status?: number; message?: string };
  if (bodyErr?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON request body.' });
  }
  if (bodyErr?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload exceeds maximum allowed size (10 MB).' });
  }
  const status = typeof bodyErr?.status === 'number' && bodyErr.status >= 400 && bodyErr.status < 600
    ? bodyErr.status
    : 500;
  if (req.path.startsWith('/api')) {
    return res.status(status).json({ error: status === 500 ? 'Internal server error.' : (bodyErr?.message || 'Request failed.') });
  }
  next(err);
});

// ─── Vite Dev / Static Production Serving ────────────────────────────────────
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ROADGUARD AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ROADGUARD AI server:', err);
  process.exit(1);
});
