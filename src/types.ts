export type NavSection =
  | 'command-centre'
  | 'live-traffic'
  | 'behaviour'
  | 'collision'
  | 'road-risk'
  | 'pedestrians'
  | 'digital-twin'
  | 'emergency'
  | 'geospatial-map'
  | 'incidents'
  | 'analytics'
  | 'agents'
  | 'data-management'
  | 'settings';

export type UserRole =
  | 'super_admin'
  | 'traffic_authority'
  | 'analyst'
  | 'emergency_coordinator'
  | 'viewer';

export const ORG_ID = 'roadguard-default';

export const SAMPLE_IMAGES = {
  intersection: '/src/assets/images/traffic_intersection_aerial_1797780295887.jpg',
  crossing: '/src/assets/images/pedestrian_crossing_urban_1797780297456.jpg',
  highway: '/src/assets/images/highway_expressway_cam_1797780297682.jpg',
  authBg: '/src/assets/images/auth_city_network_bg_1797780297660.jpg',
} as const;

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  department?: string;
  region?: string;
  role: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RoadSegment {
  id: string;
  name: string;
  corridor: string;
  region: string;
  roadClass: 'expressway' | 'arterial' | 'collector' | 'urban_intersection' | 'school_zone' | 'pedestrian_corridor';
  lat: number;
  lng: number;
  endLat: number;
  endLng: number;
  lanes?: number;
  speedLimitKmh?: number;
  trafficVolume?: number;
  weatherCondition?: string;
  visibilityKm?: number;
  roadSurface?: 'dry' | 'wet' | 'slick' | 'damaged' | 'unknown';
  historicalIncidentScore?: number;
  nearMissFrequency?: number;
  pedestrianExposure?: number;
  riskScore: number;
  riskLevel: 'low' | 'moderate' | 'high' | 'critical';
  confidence: number;
  dataSource: 'sample_dataset' | 'csv_import' | 'field_entry' | 'weather_enriched';
  orgId: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CameraSource {
  id: string;
  name: string;
  segmentId: string;
  lat: number;
  lng: number;
  sourceType: 'uploaded_video' | 'rtsp_stream' | 'http_mjpeg' | 'sample_frame';
  status: 'unconfigured' | 'disconnected' | 'sample_media' | 'active';
  calibrated: boolean;
  orgId: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type IncidentStatus =
  | 'reported'
  | 'under_verification'
  | 'verified'
  | 'response_recommended'
  | 'response_initiated'
  | 'resolved'
  | 'closed';

export interface Incident {
  id: string;
  title: string;
  description: string;
  category: 'collision' | 'near_miss' | 'pedestrian_conflict' | 'hazardous_driving' | 'road_hazard' | 'infrastructure_fault' | 'weather_disruption';
  severity: 'low' | 'medium' | 'high' | 'critical';
  status: IncidentStatus;
  segmentId?: string;
  locationLabel: string;
  lat: number;
  lng: number;
  source: 'ai_detected' | 'manual_report' | 'csv_import' | 'sample_dataset';
  confidence: number;
  assignedTo?: string;
  recommendedHospital?: string;
  humanVerified: boolean;
  orgId: string;
  createdBy: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface IncidentComment {
  id?: string;
  authorUid: string;
  authorName: string;
  body: string;
  createdAt?: unknown;
}

export interface NearMissEvent {
  id: string;
  segmentId?: string;
  locationLabel: string;
  eventType: 'rear_end' | 'lateral_merge' | 't_bone_conflict' | 'head_on_risk' | 'pedestrian_near_miss' | 'cyclist_conflict';
  severity: 'low' | 'medium' | 'high' | 'critical';
  ttcSeconds: number;
  cpaMeters: number;
  relativeSpeedKmh?: number;
  collisionRiskPct: number;
  confidence: number;
  calibrated: boolean;
  participantsSummary: string;
  explanation: string;
  recommendedAction?: string;
  sourceType: 'video_analysis' | 'image_analysis' | 'kinematic_calc' | 'sample_dataset';
  orgId: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface BehaviourEvent {
  id: string;
  segmentId?: string;
  locationLabel: string;
  objectId: string;
  category: 'aggressive_lane_change' | 'unsafe_overtaking' | 'tailgating' | 'abrupt_braking' | 'speed_variance' | 'wrong_way_indicator';
  severity: 'low' | 'medium' | 'high' | 'critical';
  evidence: string;
  confidence: number;
  riskContribution: number;
  reviewed: boolean;
  sourceType: 'video_analysis' | 'image_analysis' | 'sample_dataset';
  orgId: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface PedestrianConflict {
  id: string;
  segmentId?: string;
  crossingLabel: string;
  conflictType: 'unyielding_turn' | 'midblock_crossing' | 'signal_phase_conflict' | 'poor_visibility_approach' | 'cyclist_door_zone';
  severity: 'low' | 'medium' | 'high' | 'critical';
  pedestrianCount: number;
  minProximityMeters: number;
  calibrated: boolean;
  recommendedIntervention: string;
  confidence: number;
  sourceType: 'image_analysis' | 'video_analysis' | 'sample_dataset';
  orgId: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface SimulationScenario {
  id: string;
  name: string;
  segmentId?: string;
  engineMode: 'fallback_kinematic' | 'sumo';
  trafficVolumePct: number;
  pedestrianActivityPct: number;
  speedLimitKmh: number;
  signalGreenSec: number;
  roadClosed: boolean;
  hasPedestrianCrossing: boolean;
  baselineRiskScore: number;
  simulatedRiskScore: number;
  estimatedConflicts: number;
  avgDelaySec: number;
  congestionIndex: number;
  summary: string;
  orgId: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface AgentExecution {
  id: string;
  agentName: string;
  status: 'completed' | 'failed' | 'skipped';
  durationMs: number;
  inputSource: string;
  outputSummary: string;
  errorMessage?: string;
  modelUsed: string;
  orgId: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  category: 'critical_risk' | 'near_miss' | 'incident_reported' | 'incident_verified' | 'emergency_update' | 'agent_failure' | 'data_source';
  severity: 'info' | 'warning' | 'critical';
  read: boolean;
  userId: string;
  orgId: string;
  createdAt?: unknown;
}

export interface RiskConfig {
  id: string;
  historicalIncidentWeight: number;
  nearMissWeight: number;
  trafficDensityWeight: number;
  weatherVisibilityWeight: number;
  roadCharacteristicsWeight: number;
  pedestrianExposureWeight: number;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface DataImport {
  id: string;
  fileName: string;
  dataType: 'video' | 'image' | 'csv_incidents' | 'csv_segments' | 'sample_seed';
  recordCount: number;
  status: 'completed' | 'failed' | 'processing';
  summary: string;
  orgId: string;
  createdBy: string;
  createdAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  target: string;
  details: string;
  createdAt?: unknown;
}

export interface IntegrationStatus {
  id: string;
  name: string;
  category: 'ai' | 'weather' | 'geospatial' | 'simulation' | 'vision';
  status: 'operational' | 'unconfigured' | 'unavailable';
  detail: string;
  envVar?: string;
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return '—';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (ts instanceof Date) {
    return ts.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  return String(ts);
}
