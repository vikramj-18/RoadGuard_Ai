import { execFileSync } from 'child_process';
import { haversineKm } from './math.ts';

export interface IntegrationStatus {
  id: string;
  name: string;
  category: 'ai' | 'weather' | 'geospatial' | 'simulation' | 'vision';
  status: 'operational' | 'unconfigured' | 'unavailable';
  detail: string;
  envVar?: string;
}

// Lightweight runtime status cache for Gemini & external probes
let lastGeminiCheck: {
  ok: boolean;
  detail: string;
  checkedAt: number;
} | null = null;

export function recordGeminiHealth(ok: boolean, detail: string) {
  lastGeminiCheck = { ok, detail, checkedAt: Date.now() };
}

let cachedProbes: {
  ts: number;
  weatherStatus: IntegrationStatus['status'];
  weatherDetail: string;
  osrmStatus: IntegrationStatus['status'];
  osrmDetail: string;
  overpassStatus: IntegrationStatus['status'];
  overpassDetail: string;
} | null = null;

const PROBE_TTL_MS = 60_000;

export function detectSumoBinary(): boolean {
  try {
    execFileSync('which', ['sumo'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function validateCvServiceUrl(raw: string | undefined): { valid: boolean; normalized?: string; reason: string } {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { valid: false, reason: 'CV_SERVICE_URL is not configured.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'CV_SERVICE_URL is set but is not a valid http(s) URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, reason: 'CV_SERVICE_URL must use http:// or https:// protocol.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '169.254.169.254' ||
    host.endsWith('.local')
  ) {
    return { valid: false, reason: 'CV_SERVICE_URL points to a local or metadata host not allowed for remote health probes.' };
  }
  return { valid: true, normalized: parsed.toString().replace(/\/+$/, ''), reason: 'Valid URL format.' };
}

async function probeUrl(url: string, options: RequestInit = {}, timeoutMs = 3500): Promise<{ ok: boolean; status?: number; error?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { ...options, signal: controller.signal });
    return { ok: resp.ok, status: resp.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  } finally {
    clearTimeout(timer);
  }
}

async function runExternalProbes() {
  if (cachedProbes && Date.now() - cachedProbes.ts < PROBE_TTL_MS) {
    return cachedProbes;
  }

  const [weatherProbe, osrmProbe, overpassProbe] = await Promise.all([
    probeUrl('https://api.open-meteo.com/v1/forecast?latitude=11.0168&longitude=76.9558&current=temperature_2m'),
    probeUrl('https://router.project-osrm.org/route/v1/driving/76.9558,11.0168;76.9888,11.0108?overview=false'),
    probeUrl('https://overpass-api.de/api/status', {
      headers: {
        'User-Agent': 'ROADGUARD-AI/1.0',
        Accept: 'text/plain',
      },
    }),
  ]);

  cachedProbes = {
    ts: Date.now(),
    weatherStatus: weatherProbe.ok ? 'operational' : 'unavailable',
    weatherDetail: weatherProbe.ok
      ? 'Connected to Open-Meteo live weather feed (no API key required).'
      : `Open-Meteo probe failed (${weatherProbe.status ? `HTTP ${weatherProbe.status}` : weatherProbe.error}).`,
    osrmStatus: osrmProbe.ok ? 'operational' : 'unavailable',
    osrmDetail: osrmProbe.ok
      ? 'Connected to router.project-osrm.org for road-network routing (Haversine fallback if unreachable).'
      : `OSRM routing probe failed (${osrmProbe.status ? `HTTP ${osrmProbe.status}` : osrmProbe.error}). Haversine fallback will be used.`,
    overpassStatus: overpassProbe.ok ? 'operational' : 'unavailable',
    overpassDetail: overpassProbe.ok
      ? 'OpenStreetMap Overpass API reachable for hospital discovery.'
      : `Overpass API probe failed (${overpassProbe.status ? `HTTP ${overpassProbe.status}` : overpassProbe.error}). Alternate mirror will be attempted on demand.`,
  };

  return cachedProbes;
}

export async function getSystemHealth(): Promise<{
  timestamp: string;
  integrations: IntegrationStatus[];
}> {
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
  const hasSumo = detectSumoBinary();
  const cvCheck = validateCvServiceUrl(process.env.CV_SERVICE_URL);

  const probes = await runExternalProbes();

  let geminiStatus: IntegrationStatus['status'] = 'unconfigured';
  let geminiDetail = 'GEMINI_API_KEY is not configured in environment secrets.';
  if (hasGeminiKey) {
    if (lastGeminiCheck) {
      geminiStatus = lastGeminiCheck.ok ? 'operational' : 'unavailable';
      geminiDetail = lastGeminiCheck.detail;
    } else {
      geminiStatus = 'unconfigured';
      geminiDetail = 'GEMINI_API_KEY is present, but a live Gemini API request has not yet been verified in this runtime.';
    }
  }

  let cvStatus: IntegrationStatus['status'] = 'unconfigured';
  let cvDetail = cvCheck.reason;
  if (cvCheck.valid && cvCheck.normalized) {
    const cvProbe = await probeUrl(`${cvCheck.normalized}/health`, {}, 2500);
    cvStatus = cvProbe.ok ? 'operational' : 'unavailable';
    cvDetail = cvProbe.ok
      ? 'Connected to external YOLO/OpenCV computer vision sidecar.'
      : `CV_SERVICE_URL is configured but unreachable (${cvProbe.status ? `HTTP ${cvProbe.status}` : cvProbe.error}).`;
  } else if (process.env.CV_SERVICE_URL && process.env.CV_SERVICE_URL.trim().length > 0) {
    cvStatus = 'unconfigured';
    cvDetail = `${cvCheck.reason} Static frame inspection uses Gemini multimodal vision when available.`;
  } else {
    cvStatus = 'unconfigured';
    cvDetail = 'No real-time YOLO/OpenCV worker configured (CV_SERVICE_URL). Static images and browser-decoded video frames use Gemini multimodal vision.';
  }

  return {
    timestamp: new Date().toISOString(),
    integrations: [
      {
        id: 'gemini_ai',
        name: 'Gemini Multi-Agent AI',
        category: 'ai',
        status: geminiStatus,
        detail: geminiDetail,
        envVar: 'GEMINI_API_KEY',
      },
      {
        id: 'open_meteo',
        name: 'Open-Meteo Weather API',
        category: 'weather',
        status: probes.weatherStatus,
        detail: probes.weatherDetail,
      },
      {
        id: 'overpass_hospitals',
        name: 'OpenStreetMap Overpass (Hospitals)',
        category: 'geospatial',
        status: probes.overpassStatus,
        detail: probes.overpassDetail,
      },
      {
        id: 'osrm_routing',
        name: 'OSRM Driving Routing',
        category: 'geospatial',
        status: probes.osrmStatus,
        detail: probes.osrmDetail,
      },
      {
        id: 'sumo_sim',
        name: 'SUMO Traffic Simulator',
        category: 'simulation',
        status: hasSumo ? 'operational' : 'unavailable',
        detail: hasSumo
          ? 'Local SUMO binary detected.'
          : 'SUMO binary not installed on host. Kinematic fallback simulation engine (Greenshields + Webster delay) is active and clearly labeled.',
        envVar: 'SUMO_HOME',
      },
      {
        id: 'yolo_opencv',
        name: 'OpenCV / YOLO CV Sidecar',
        category: 'vision',
        status: cvStatus,
        detail: cvDetail,
        envVar: 'CV_SERVICE_URL',
      },
    ],
  };
}

export async function fetchLiveWeather(lat: number, lng: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&current=temperature_2m,relative_humidity_2m,precipitation,rain,weather_code,cloud_cover,wind_speed_10m,visibility`;
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'ROADGUARD-AI/1.0', Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw new Error(`Open-Meteo returned HTTP ${resp.status}`);
    }
    const json = (await resp.json()) as {
      current?: {
        time?: string;
        temperature_2m?: number;
        relative_humidity_2m?: number;
        precipitation?: number;
        weather_code?: number;
        cloud_cover?: number;
        wind_speed_10m?: number;
        visibility?: number;
      };
    };
    const c = json.current || {};
    const visKm = typeof c.visibility === 'number' && Number.isFinite(c.visibility)
      ? Number((c.visibility / 1000).toFixed(1))
      : null;
    const code = c.weather_code ?? 0;
    const condition = decodeWmoCode(code);
    let severityScore = 10;
    if (c.precipitation && c.precipitation > 0) severityScore += Math.min(45, c.precipitation * 12);
    if (visKm !== null && visKm < 8) severityScore += Math.min(35, (8 - visKm) * 5);
    if (c.wind_speed_10m && c.wind_speed_10m > 30) severityScore += Math.min(20, (c.wind_speed_10m - 30) * 0.8);
    if (code >= 61) severityScore = Math.max(severityScore, 55);
    if (code >= 95) severityScore = 92;

    return {
      source: 'open-meteo',
      live: true,
      observedAt: c.time || new Date().toISOString(),
      temperatureC: c.temperature_2m ?? null,
      humidityPct: c.relative_humidity_2m ?? null,
      precipitationMm: c.precipitation ?? 0,
      windSpeedKmh: c.wind_speed_10m ?? null,
      visibilityKm: visKm,
      condition,
      weatherSeverityScore: Math.round(Math.min(100, severityScore)),
    };
  } finally {
    clearTimeout(timer);
  }
}

function decodeWmoCode(code: number): string {
  if (code === 0) return 'Clear';
  if (code <= 3) return 'Partly Cloudy';
  if (code <= 48) return 'Fog / Haze';
  if (code <= 57) return 'Drizzle';
  if (code <= 67) return 'Rain';
  if (code <= 77) return 'Snow';
  if (code <= 82) return 'Rain Showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Mixed Conditions';
}

export interface HospitalFacility {
  id: string;
  name: string;
  lat: number;
  lng: number;
  distanceKm: number;
  emergency: string;
  source: 'osm_overpass';
}

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

export async function findNearbyHospitals(lat: number, lng: number, radiusMeters = 8000): Promise<{
  source: 'osm_overpass';
  live: boolean;
  hospitals: HospitalFacility[];
  error?: string;
}> {
  const safeRadius = Math.min(25000, Math.max(1000, Math.round(radiusMeters)));
  const overpassQuery = `[out:json][timeout:8];(node["amenity"="hospital"](around:${safeRadius},${lat},${lng});way["amenity"="hospital"](around:${safeRadius},${lat},${lng}););out center 12;`;

  let lastError = 'All Overpass endpoints failed to respond.';
  for (const endpoint of OVERPASS_ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': 'ROADGUARD-AI/1.0',
        },
        body: `data=${encodeURIComponent(overpassQuery)}`,
        signal: controller.signal,
      });
      if (!resp.ok) {
        lastError = `Overpass endpoint returned HTTP ${resp.status}.`;
        continue;
      }
      const data = (await resp.json()) as {
        elements?: Array<{
          id: number;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: Record<string, string>;
        }>;
      };
      const hospitals: HospitalFacility[] = (data.elements || [])
        .map((el) => {
          const hLat = el.lat ?? el.center?.lat;
          const hLng = el.lon ?? el.center?.lon;
          if (hLat === undefined || hLng === undefined) return null;
          return {
            id: `osm-${el.id}`,
            name: el.tags?.name || 'Unnamed Hospital Facility',
            lat: hLat,
            lng: hLng,
            distanceKm: haversineKm(lat, lng, hLat, hLng),
            emergency: el.tags?.emergency || 'unspecified',
            source: 'osm_overpass' as const,
          };
        })
        .filter((x): x is HospitalFacility => x !== null)
        .sort((a, b) => a.distanceKm - b.distanceKm)
        .slice(0, 8);

      return { source: 'osm_overpass', live: true, hospitals };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Failed to query OpenStreetMap Overpass API.';
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    source: 'osm_overpass',
    live: false,
    hospitals: [],
    error: `${lastError} Retry shortly or verify external network access.`,
  };
}

export async function calculateEmergencyRoute(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'ROADGUARD-AI/1.0', Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw new Error(`OSRM returned HTTP ${resp.status}`);
    }
    const json = (await resp.json()) as {
      code?: string;
      routes?: Array<{
        distance: number;
        duration: number;
        geometry: { coordinates: Array<[number, number]> };
      }>;
    };
    const route = json.routes?.[0];
    if (!route) {
      throw new Error('No route returned by OSRM');
    }
    return {
      source: 'osrm_live',
      live: true,
      distanceKm: Number((route.distance / 1000).toFixed(2)),
      durationMin: Number((route.duration / 60).toFixed(1)),
      coordinates: route.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]),
      note: 'Live road-network route computed via OSRM. Does not include real-time traffic congestion.',
    };
  } catch (err) {
    const straightKm = haversineKm(fromLat, fromLng, toLat, toLng);
    const estRoadKm = Number((straightKm * 1.28).toFixed(2));
    return {
      source: 'haversine_fallback',
      live: false,
      distanceKm: estRoadKm,
      durationMin: Number(((estRoadKm / 34) * 60).toFixed(1)),
      coordinates: [
        [fromLat, fromLng],
        [toLat, toLng],
      ] as Array<[number, number]>,
      note: `OSRM unreachable (${err instanceof Error ? err.message : 'network error'}). Displaying straight-line Haversine estimate adjusted by 1.28x urban detour factor.`,
    };
  } finally {
    clearTimeout(timer);
  }
}
