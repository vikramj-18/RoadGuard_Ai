/**
 * Mathematical, kinematic, and explainable risk scoring algorithms for ROADGUARD AI.
 * All physical units assume calibrated coordinates unless explicitly marked uncalibrated.
 */

export interface TrajectoryActor {
  id: string;
  label: string;
  x: number; // meters (or normalized units when uncalibrated)
  y: number;
  vx: number; // m/s (or units/s)
  vy: number;
  type: 'vehicle' | 'pedestrian' | 'cyclist' | 'heavy_vehicle';
}

export interface TTCResult {
  actorA: string;
  actorB: string;
  distanceMeters: number;
  relativeSpeedMs: number;
  relativeSpeedKmh: number;
  timeToClosestApproachSec: number;
  closestPointDistanceMeters: number;
  ttcSeconds: number | null;
  collisionRiskPct: number;
  severity: 'low' | 'medium' | 'high' | 'critical';
  extrapolatedA: Array<{ t: number; x: number; y: number }>;
  extrapolatedB: Array<{ t: number; x: number; y: number }>;
  assumptions: string;
  calibrated: boolean;
}

const DEFAULT_COLLISION_RADIUS_M = 2.6;

export function calculateTTCAndCPA(
  a: TrajectoryActor,
  b: TrajectoryActor,
  collisionRadiusMeters = DEFAULT_COLLISION_RADIUS_M,
  horizonSeconds = 8,
  calibrated = true
): TTCResult {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const vx = b.vx - a.vx;
  const vy = b.vy - a.vy;

  const distNow = Math.hypot(rx, ry);
  const relSpeedMs = Math.hypot(vx, vy);
  const vDotV = vx * vx + vy * vy;

  // Time to closest point of approach: t_cpa = -(r · v) / (v · v)
  let tCpa = 0;
  if (vDotV > 1e-6) {
    tCpa = -(rx * vx + ry * vy) / vDotV;
  }
  const tClamped = Math.max(0, Math.min(horizonSeconds, tCpa));

  const cpaX = rx + vx * tClamped;
  const cpaY = ry + vy * tClamped;
  const cpaDist = Math.hypot(cpaX, cpaY);

  // Determine exact TTC if objects enter collisionRadius within horizon
  let ttcSeconds: number | null = null;
  if (distNow <= collisionRadiusMeters) {
    ttcSeconds = 0;
  } else if (vDotV > 1e-6 && tCpa > 0) {
    // Solve |r + v*t|^2 = R^2
    const qa = vDotV;
    const qb = 2 * (rx * vx + ry * vy);
    const qc = rx * rx + ry * ry - collisionRadiusMeters * collisionRadiusMeters;
    const disc = qb * qb - 4 * qa * qc;
    if (disc >= 0) {
      const tHit = (-qb - Math.sqrt(disc)) / (2 * qa);
      if (tHit >= 0 && tHit <= horizonSeconds) {
        ttcSeconds = Number(tHit.toFixed(2));
      }
    }
  }

  // Risk score based on CPA margin & TTC urgency (uncertainty-aware)
  const proximityFactor = Math.max(0, Math.min(1, 1 - cpaDist / (collisionRadiusMeters * 3.8)));
  const closing = (rx * vx + ry * vy) < 0;
  const timeFactor = ttcSeconds !== null
    ? Math.max(0, Math.min(1, 1 - ttcSeconds / horizonSeconds))
    : closing
      ? Math.max(0, Math.min(0.65, 1 - tClamped / horizonSeconds))
      : 0.05;

  const vulnerabilityBoost = a.type === 'pedestrian' || b.type === 'pedestrian' || a.type === 'cyclist' || b.type === 'cyclist'
    ? 1.18
    : 1.0;

  const rawRisk = Math.min(100, Math.round((proximityFactor * 55 + timeFactor * 45) * vulnerabilityBoost));
  const severity: TTCResult['severity'] =
    rawRisk >= 80 || (ttcSeconds !== null && ttcSeconds <= 1.5)
      ? 'critical'
      : rawRisk >= 58 || (ttcSeconds !== null && ttcSeconds <= 3.0)
        ? 'high'
        : rawRisk >= 32
          ? 'medium'
          : 'low';

  const steps = 10;
  const extrapolatedA: Array<{ t: number; x: number; y: number }> = [];
  const extrapolatedB: Array<{ t: number; x: number; y: number }> = [];
  for (let i = 0; i <= steps; i++) {
    const t = Number(((horizonSeconds / steps) * i).toFixed(2));
    extrapolatedA.push({ t, x: Number((a.x + a.vx * t).toFixed(2)), y: Number((a.y + a.vy * t).toFixed(2)) });
    extrapolatedB.push({ t, x: Number((b.x + b.vx * t).toFixed(2)), y: Number((b.y + b.vy * t).toFixed(2)) });
  }

  return {
    actorA: a.label,
    actorB: b.label,
    distanceMeters: Number(distNow.toFixed(2)),
    relativeSpeedMs: Number(relSpeedMs.toFixed(2)),
    relativeSpeedKmh: Number((relSpeedMs * 3.6).toFixed(1)),
    timeToClosestApproachSec: Number(tClamped.toFixed(2)),
    closestPointDistanceMeters: Number(cpaDist.toFixed(2)),
    ttcSeconds,
    collisionRiskPct: rawRisk,
    severity,
    extrapolatedA,
    extrapolatedB,
    calibrated,
    assumptions: calibrated
      ? `Constant-velocity linear extrapolation over ${horizonSeconds}s horizon with ${collisionRadiusMeters}m conflict envelope. Does not guarantee collision certainty; ignores braking or steering maneuvers.`
      : `Uncalibrated relative-unit estimate over ${horizonSeconds}s horizon. Camera homography calibration is required before treating values as physical meters or km/h.`,
  };
}

export interface RiskWeights {
  historicalIncidentWeight: number;
  nearMissWeight: number;
  trafficDensityWeight: number;
  weatherVisibilityWeight: number;
  roadCharacteristicsWeight: number;
  pedestrianExposureWeight: number;
}

export interface RiskFactorInput {
  historicalIncidentScore?: number | null; // 0-100
  nearMissFrequency?: number | null; // count or normalized 0-100
  trafficVolume?: number | null; // vehicles/hr
  weatherSeverity?: number | null; // 0-100
  roadCharacteristicsRisk?: number | null; // 0-100
  pedestrianExposure?: number | null; // 0-100
}

export interface RiskCalculationOutput {
  overallScore: number;
  riskLevel: 'low' | 'moderate' | 'high' | 'critical';
  confidence: number;
  missingFactors: string[];
  contributions: Array<{
    factor: string;
    rawValue: number | null;
    weightPct: number;
    weightedContribution: number | null;
    status: 'measured' | 'missing';
  }>;
}

export function calculateDynamicRoadRisk(
  input: RiskFactorInput,
  weights: RiskWeights
): RiskCalculationOutput {
  // Normalize volume (0..3500 veh/hr -> 0..100)
  const densityNorm = input.trafficVolume === null || input.trafficVolume === undefined
    ? null
    : Math.max(0, Math.min(100, (input.trafficVolume / 3200) * 100));

  const nearMissNorm = input.nearMissFrequency === null || input.nearMissFrequency === undefined
    ? null
    : Math.max(0, Math.min(100, input.nearMissFrequency <= 20 ? input.nearMissFrequency * 5 : input.nearMissFrequency));

  const factors: Array<{ key: string; label: string; value: number | null; weight: number }> = [
    { key: 'historical', label: 'Historical Incidents', value: input.historicalIncidentScore ?? null, weight: weights.historicalIncidentWeight },
    { key: 'nearMiss', label: 'Near-Miss Frequency', value: nearMissNorm, weight: weights.nearMissWeight },
    { key: 'density', label: 'Traffic Density', value: densityNorm, weight: weights.trafficDensityWeight },
    { key: 'weather', label: 'Weather & Visibility', value: input.weatherSeverity ?? null, weight: weights.weatherVisibilityWeight },
    { key: 'road', label: 'Road Characteristics', value: input.roadCharacteristicsRisk ?? null, weight: weights.roadCharacteristicsWeight },
    { key: 'pedestrian', label: 'Pedestrian Exposure', value: input.pedestrianExposure ?? null, weight: weights.pedestrianExposureWeight },
  ];

  const totalDeclaredWeight = factors.reduce((acc, f) => acc + f.weight, 0) || 100;
  const presentWeight = factors.filter((f) => f.value !== null).reduce((acc, f) => acc + f.weight, 0);
  const missingFactors = factors.filter((f) => f.value === null).map((f) => f.label);

  // Renormalize over available factors so missing data is never falsely counted as zero risk!
  let weightedSum = 0;
  const contributions = factors.map((f) => {
    const normalizedWeightPct = (f.weight / totalDeclaredWeight) * 100;
    if (f.value === null) {
      return {
        factor: f.label,
        rawValue: null,
        weightPct: Number(normalizedWeightPct.toFixed(1)),
        weightedContribution: null,
        status: 'missing' as const,
      };
    }
    const clamped = Math.max(0, Math.min(100, f.value));
    const renormalized = presentWeight > 0 ? (clamped * f.weight) / presentWeight : 0;
    weightedSum += renormalized;
    return {
      factor: f.label,
      rawValue: Number(clamped.toFixed(1)),
      weightPct: Number(normalizedWeightPct.toFixed(1)),
      weightedContribution: Number(renormalized.toFixed(1)),
      status: 'measured' as const,
    };
  });

  const overallScore = Number(Math.max(0, Math.min(100, weightedSum)).toFixed(1));
  const confidence = Number(Math.max(0, Math.min(100, (presentWeight / totalDeclaredWeight) * 100)).toFixed(0));
  const riskLevel: RiskCalculationOutput['riskLevel'] =
    overallScore >= 78 ? 'critical'
      : overallScore >= 58 ? 'high'
        : overallScore >= 36 ? 'moderate'
          : 'low';

  return { overallScore, riskLevel, confidence, missingFactors, contributions };
}

export interface SimulationInput {
  name: string;
  baselineRiskScore: number;
  baselineVolumeVehHr: number;
  trafficVolumePct: number; // 10 - 400
  pedestrianActivityPct: number; // 0 - 400
  speedLimitKmh: number; // 10 - 160
  signalGreenSec: number; // 10 - 180
  roadClosed: boolean;
  hasPedestrianCrossing: boolean;
}

export interface SimulationResult {
  engineMode: 'fallback_kinematic';
  baselineRiskScore: number;
  simulatedRiskScore: number;
  riskDelta: number;
  estimatedConflicts: number;
  avgDelaySec: number;
  congestionIndex: number;
  effectiveSpeedKmh: number;
  throughputVehHr: number;
  timeline: Array<{ minute: number; densityPct: number; conflicts: number; avgSpeedKmh: number }>;
  summary: string;
}

/**
 * Fallback computational traffic model (Greenshields density-speed + Webster signal delay + conflict exposure)
 * Used transparently whenever external SUMO binary is not installed in the host environment.
 */
export function runKinematicSimulation(input: SimulationInput): SimulationResult {
  const capacityVehHr = input.roadClosed ? 0 : 1850;
  const demandVehHr = Math.max(0, input.baselineVolumeVehHr * (input.trafficVolumePct / 100));
  const cycleSec = Math.max(40, input.signalGreenSec + 36);
  const greenRatio = input.roadClosed ? 0 : Math.min(0.82, input.signalGreenSec / cycleSec);
  const effectiveCap = Math.max(1, capacityVehHr * greenRatio);
  const vOverC = input.roadClosed ? 1.8 : demandVehHr / effectiveCap;

  // Greenshields speed-density relationship
  const freeFlow = input.speedLimitKmh;
  const densityRatio = Math.min(0.95, vOverC * 0.68);
  const effectiveSpeedKmh = input.roadClosed ? 0 : Math.max(8, Number((freeFlow * (1 - densityRatio * 0.72)).toFixed(1)));

  // Simplified Webster average control delay (seconds)
  const satRatio = Math.min(0.98, vOverC);
  const uniformDelay = input.roadClosed
    ? 240
    : (0.5 * cycleSec * Math.pow(1 - greenRatio, 2)) / Math.max(0.08, 1 - Math.min(0.92, greenRatio * satRatio));
  const overflowDelay = input.roadClosed ? 120 : vOverC > 0.85 ? Math.pow(vOverC - 0.85, 2) * 180 : 0;
  const avgDelaySec = Number(Math.min(360, Math.max(4, uniformDelay + overflowDelay)).toFixed(1));

  const congestionIndex = input.roadClosed ? 100 : Math.round(Math.min(100, vOverC * 72));
  const throughputVehHr = input.roadClosed ? 0 : Math.round(Math.min(demandVehHr, effectiveCap));

  // Speed kinetic energy factor + pedestrian crossing safety factor
  const speedRiskFactor = Math.pow(input.speedLimitKmh / 50, 1.35);
  const volumeFactor = Math.pow(input.trafficVolumePct / 100, 0.75);
  const pedRiskFactor = 1 + (input.pedestrianActivityPct / 100) * (input.hasPedestrianCrossing ? 0.14 : 0.36);
  const crossingReduction = input.hasPedestrianCrossing ? 0.82 : 1.0;
  const closureFactor = input.roadClosed ? 0.38 : 1.0;

  const rawSimRisk = input.baselineRiskScore * (0.45 + 0.55 * speedRiskFactor * volumeFactor) * pedRiskFactor * crossingReduction * closureFactor;
  const simulatedRiskScore = Number(Math.max(4, Math.min(100, rawSimRisk)).toFixed(1));
  const riskDelta = Number((simulatedRiskScore - input.baselineRiskScore).toFixed(1));

  const estimatedConflicts = Number(
    (input.roadClosed ? 0.4 : (demandVehHr / 420) * speedRiskFactor * pedRiskFactor * crossingReduction * 1.4).toFixed(1)
  );

  // 12-interval (60-minute) dynamic wave timeline
  const timeline = Array.from({ length: 12 }, (_, idx) => {
    const minute = (idx + 1) * 5;
    const wave = 0.82 + 0.28 * Math.sin((idx / 11) * Math.PI);
    const dPct = Math.round(Math.min(100, congestionIndex * wave));
    const spd = input.roadClosed ? 0 : Number(Math.max(6, effectiveSpeedKmh * (1.12 - 0.22 * wave)).toFixed(1));
    const conf = Number((estimatedConflicts * wave * 0.25).toFixed(2));
    return { minute, densityPct: dPct, conflicts: conf, avgSpeedKmh: spd };
  });

  const direction = riskDelta <= -1 ? `reduces estimated risk by ${Math.abs(riskDelta)} pts` : riskDelta >= 1 ? `increases estimated risk by ${riskDelta} pts` : 'keeps estimated risk near baseline';
  const summary = `Kinematic fallback model (SUMO unavailable): ${direction} (${input.baselineRiskScore} -> ${simulatedRiskScore}/100). Projected ${estimatedConflicts} conflicts/hr, avg delay ${avgDelaySec}s, effective speed ${effectiveSpeedKmh} km/h. ${input.roadClosed ? 'Corridor closed — spillover risk to parallel arterials not modeled.' : input.hasPedestrianCrossing ? 'Protected pedestrian crossing mitigation applied.' : 'Unprotected pedestrian crossing assumption active.'}`;

  return {
    engineMode: 'fallback_kinematic',
    baselineRiskScore: input.baselineRiskScore,
    simulatedRiskScore,
    riskDelta,
    estimatedConflicts,
    avgDelaySec,
    congestionIndex,
    effectiveSpeedKmh,
    throughputVehHr,
    timeline,
    summary,
  };
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}
