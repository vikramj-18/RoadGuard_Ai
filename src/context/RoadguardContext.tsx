import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  deleteDoc,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { buildSyntheticSeedData } from '../lib/sampleData.ts';
import {
  ORG_ID,
  type AgentExecution,
  type AuditLog,
  type BehaviourEvent,
  type CameraSource,
  type DataImport,
  type Incident,
  type IntegrationStatus,
  type NearMissEvent,
  type NotificationItem,
  type PedestrianConflict,
  type RiskConfig,
  type RoadSegment,
  type SimulationScenario,
  type UserProfile,
  type UserRole,
} from '../types.ts';

const BOOTSTRAPPED_ADMIN_EMAIL = 'vikram.j2025aids@sece.ac.in';

const DEFAULT_RISK_CONFIG: RiskConfig = {
  id: 'default',
  historicalIncidentWeight: 25,
  nearMissWeight: 25,
  trafficDensityWeight: 15,
  weatherVisibilityWeight: 15,
  roadCharacteristicsWeight: 10,
  pedestrianExposureWeight: 10,
  updatedBy: 'system',
};

interface ContextValue {
  user: User | null;
  profile: UserProfile | null;
  role: UserRole;
  authReady: boolean;
  loadingData: boolean;
  dataError: string | null;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  region: string;
  setRegion: (r: string) => void;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshAll: () => Promise<void>;
  health: IntegrationStatus[];
  refreshHealth: () => Promise<void>;

  // Persistent Firestore collections
  roadSegments: RoadSegment[];
  cameras: CameraSource[];
  incidents: Incident[];
  nearMissEvents: NearMissEvent[];
  behaviourEvents: BehaviourEvent[];
  pedestrianConflicts: PedestrianConflict[];
  scenarios: SimulationScenario[];
  agentExecutions: AgentExecution[];
  notifications: NotificationItem[];
  dataImports: DataImport[];
  auditLogs: AuditLog[];
  riskConfig: RiskConfig;

  // Capabilities
  canEdit: boolean;
  isAuthority: boolean;
  isAdmin: boolean;

  // Actions
  seedSampleDataset: () => Promise<void>;
  createIncident: (data: Omit<Incident, 'id' | 'orgId' | 'createdBy' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateIncident: (id: string, patch: Partial<Pick<Incident, 'status' | 'severity' | 'assignedTo' | 'recommendedHospital' | 'humanVerified' | 'description'>>) => Promise<void>;
  createRoadSegment: (data: Omit<RoadSegment, 'id' | 'orgId' | 'createdBy' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  updateRoadSegment: (id: string, patch: Partial<RoadSegment>) => Promise<void>;
  deleteRoadSegment: (id: string) => Promise<void>;
  createCamera: (data: Omit<CameraSource, 'id' | 'orgId' | 'createdBy' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  createNearMissEvent: (data: Omit<NearMissEvent, 'id' | 'orgId' | 'createdBy' | 'createdAt'>) => Promise<void>;
  createBehaviourEvent: (data: Omit<BehaviourEvent, 'id' | 'orgId' | 'createdBy' | 'createdAt'>) => Promise<void>;
  toggleBehaviourReviewed: (id: string, reviewed: boolean) => Promise<void>;
  createPedestrianConflict: (data: Omit<PedestrianConflict, 'id' | 'orgId' | 'createdBy' | 'createdAt'>) => Promise<void>;
  saveSimulationScenario: (data: Omit<SimulationScenario, 'id' | 'orgId' | 'createdBy' | 'createdAt'>) => Promise<void>;
  logAgentExecution: (data: Omit<AgentExecution, 'id' | 'orgId' | 'createdBy' | 'createdAt'>) => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  saveRiskConfig: (cfg: Omit<RiskConfig, 'id' | 'updatedBy' | 'updatedAt'>) => Promise<void>;
  recordDataImport: (entry: Omit<DataImport, 'id' | 'orgId' | 'createdBy' | 'createdAt'>) => Promise<void>;
  writeAuditLog: (action: string, target: string, details: string) => Promise<void>;
  pushNotification: (title: string, message: string, category: NotificationItem['category'], severity: NotificationItem['severity']) => Promise<void>;
}

const RoadguardContext = createContext<ContextValue | null>(null);

function makeId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

function friendlyErrorMessage(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed?.error) {
      if (parsed.error.includes('Missing or insufficient permissions')) {
        return `Permission denied for ${parsed.operationType || 'operation'} on ${parsed.path || 'record'}. Verify your account email is verified and your role has access.`;
      }
      return parsed.error;
    }
  } catch {
    // Plain text message
  }
  return raw || fallback;
}

export function RoadguardProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<UserRole>('viewer');
  const [authReady, setAuthReady] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [region, setRegion] = useState('All Regions');
  const [health, setHealth] = useState<IntegrationStatus[]>([]);

  const [roadSegments, setRoadSegments] = useState<RoadSegment[]>([]);
  const [cameras, setCameras] = useState<CameraSource[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [nearMissEvents, setNearMissEvents] = useState<NearMissEvent[]>([]);
  const [behaviourEvents, setBehaviourEvents] = useState<BehaviourEvent[]>([]);
  const [pedestrianConflicts, setPedestrianConflicts] = useState<PedestrianConflict[]>([]);
  const [scenarios, setScenarios] = useState<SimulationScenario[]>([]);
  const [agentExecutions, setAgentExecutions] = useState<AgentExecution[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [dataImports, setDataImports] = useState<DataImport[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [riskConfig, setRiskConfig] = useState<RiskConfig>(DEFAULT_RISK_CONFIG);

  // Apply dual-theme class strictly synced on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const resp = await fetch('/api/health');
      if (resp.ok) {
        const json = (await resp.json()) as { integrations: IntegrationStatus[] };
        setHealth(json.integrations || []);
      }
    } catch {
      // Leave health untouched on transient failure
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  const isAdmin = role === 'super_admin';
  const isAuthority = role === 'super_admin' || role === 'traffic_authority';
  const canEdit = role === 'super_admin' || role === 'traffic_authority' || role === 'analyst' || role === 'emergency_coordinator';

  const ensureUserBootstrap = useCallback(async (u: User): Promise<UserRole> => {
    if (!u.emailVerified) {
      setRole('viewer');
      setProfile({
        uid: u.uid,
        email: u.email || 'unknown@roadguard.local',
        displayName: (u.displayName || u.email?.split('@')[0] || 'Operator').slice(0, 120),
        role: 'viewer',
        department: 'Unverified Account',
        region: 'Pending Verification',
      });
      setDataError('Your email address is not verified yet. Please verify your email before accessing or modifying workspace records.');
      return 'viewer';
    }
    const isBootAdmin = u.emailVerified && u.email === BOOTSTRAPPED_ADMIN_EMAIL;
    const roleRef = doc(db, 'userRoles', u.uid);
    const profileRef = doc(db, 'users', u.uid);

    let assignedRole: UserRole = isBootAdmin ? 'super_admin' : 'viewer';
    try {
      const roleSnap = await getDoc(roleRef);
      if (!roleSnap.exists()) {
        await setDoc(roleRef, {
          uid: u.uid,
          role: assignedRole,
          orgId: ORG_ID,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const data = roleSnap.data() as { role?: UserRole };
        assignedRole = data.role || assignedRole;
        if (isBootAdmin && assignedRole !== 'super_admin') {
          assignedRole = 'super_admin';
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `userRoles/${u.uid}`);
    }

    try {
      const profSnap = await getDoc(profileRef);
      if (!profSnap.exists()) {
        const newProf: UserProfile = {
          uid: u.uid,
          email: u.email || 'unknown@roadguard.local',
          displayName: (u.displayName || u.email?.split('@')[0] || 'Operator').slice(0, 120),
          role: assignedRole,
          department: isBootAdmin ? 'Command Administration' : 'Traffic Operations',
          region: 'Coimbatore Central',
        };
        await setDoc(profileRef, {
          ...newProf,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setProfile(newProf);
      } else {
        setProfile(profSnap.data() as UserProfile);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${u.uid}`);
    }

    setRole(assignedRole);
    return assignedRole;
  }, []);

  const loadOrgCollections = useCallback(async (activeRole: UserRole) => {
    setLoadingData(true);
    setDataError(null);
    const orgFilter = where('orgId', '==', ORG_ID);

    try {
      const [
        segSnap,
        camSnap,
        incSnap,
        nmSnap,
        bhSnap,
        pedSnap,
        scnSnap,
        agSnap,
        notifSnap,
        impSnap,
        cfgSnap,
      ] = await Promise.all([
        getDocs(query(collection(db, 'roadSegments'), orgFilter, limit(60))),
        getDocs(query(collection(db, 'cameraSources'), orgFilter, limit(40))),
        getDocs(query(collection(db, 'incidents'), orgFilter, limit(80))),
        getDocs(query(collection(db, 'nearMissEvents'), orgFilter, limit(80))),
        getDocs(query(collection(db, 'behaviourEvents'), orgFilter, limit(80))),
        getDocs(query(collection(db, 'pedestrianConflicts'), orgFilter, limit(60))),
        getDocs(query(collection(db, 'simulationScenarios'), orgFilter, limit(40))),
        getDocs(query(collection(db, 'agentExecutions'), orgFilter, limit(60))),
        getDocs(query(collection(db, 'notifications'), orgFilter, limit(50))),
        getDocs(query(collection(db, 'dataImports'), orgFilter, limit(40))),
        getDoc(doc(db, 'riskConfig', 'default')),
      ]);

      setRoadSegments(segSnap.docs.map((d) => d.data() as RoadSegment));
      setCameras(camSnap.docs.map((d) => d.data() as CameraSource));
      setIncidents(incSnap.docs.map((d) => d.data() as Incident));
      setNearMissEvents(nmSnap.docs.map((d) => d.data() as NearMissEvent));
      setBehaviourEvents(bhSnap.docs.map((d) => d.data() as BehaviourEvent));
      setPedestrianConflicts(pedSnap.docs.map((d) => d.data() as PedestrianConflict));
      setScenarios(scnSnap.docs.map((d) => d.data() as SimulationScenario));
      setAgentExecutions(agSnap.docs.map((d) => d.data() as AgentExecution));
      setNotifications(notifSnap.docs.map((d) => d.data() as NotificationItem));
      setDataImports(impSnap.docs.map((d) => d.data() as DataImport));
      if (cfgSnap.exists()) {
        setRiskConfig(cfgSnap.data() as RiskConfig);
      }

      if (activeRole === 'super_admin' || activeRole === 'traffic_authority') {
        const auditSnap = await getDocs(query(collection(db, 'auditLogs'), limit(50)));
        setAuditLogs(auditSnap.docs.map((d) => d.data() as AuditLog));
      } else {
        setAuditLogs([]);
      }
    } catch (err) {
      const msg = friendlyErrorMessage(err, 'Failed to load workspace records.');
      setDataError(msg);
      console.error('Failed loading Firestore collections:', err);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        try {
          const r = await ensureUserBootstrap(nextUser);
          await loadOrgCollections(r);
        } catch (err) {
          setDataError(err instanceof Error ? err.message : 'Account initialization error.');
        }
      } else {
        setProfile(null);
        setRole('viewer');
        setDataError(null);
        setRiskConfig(DEFAULT_RISK_CONFIG);
        setRoadSegments([]);
        setCameras([]);
        setIncidents([]);
        setNearMissEvents([]);
        setBehaviourEvents([]);
        setPedestrianConflicts([]);
        setScenarios([]);
        setAgentExecutions([]);
        setNotifications([]);
        setDataImports([]);
        setAuditLogs([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [ensureUserBootstrap, loadOrgCollections]);

  const signIn = useCallback(async () => {
    await signInWithPopup(auth, googleProvider);
  }, []);

  const signOut = useCallback(async () => {
    await firebaseSignOut(auth);
  }, []);

  const refreshAll = useCallback(async () => {
    if (!user) return;
    await loadOrgCollections(role);
  }, [user, role, loadOrgCollections]);

  const writeAuditLog = useCallback(async (action: string, target: string, details: string) => {
    if (!user) return;
    const id = makeId('aud');
    try {
      await setDoc(doc(db, 'auditLogs', id), {
        id,
        actorUid: user.uid,
        actorEmail: user.email || 'unknown@roadguard.local',
        action: action.slice(0, 140),
        target: target.slice(0, 180),
        details: details.slice(0, 600),
        createdAt: serverTimestamp(),
      });
    } catch {
      // Do not break user flows if audit log write is restricted
    }
  }, [user]);

  const pushNotification = useCallback(async (
    title: string,
    message: string,
    category: NotificationItem['category'],
    severity: NotificationItem['severity']
  ) => {
    if (!user || !canEdit) return;
    const id = makeId('ntf');
    const payload = {
      id,
      title: title.slice(0, 160),
      message: message.slice(0, 600),
      category,
      severity,
      read: false,
      userId: user.uid,
      orgId: ORG_ID,
      createdAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'notifications', id), payload);
      setNotifications((prev) => [{ ...payload, createdAt: new Date() }, ...prev]);
    } catch {
      // Non-blocking
    }
  }, [user, canEdit]);

  const seedSampleDataset = useCallback(async () => {
    if (!user || !canEdit) {
      throw new Error('Editor or Administrator role is required to load test datasets.');
    }
    const seed = buildSyntheticSeedData(user.uid);
    const batch = writeBatch(db);
    seed.roadSegments.forEach((s) =>
      batch.set(doc(db, 'roadSegments', s.id), { ...s, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
    );
    seed.cameraSources.forEach((c) =>
      batch.set(doc(db, 'cameraSources', c.id), { ...c, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
    );
    seed.incidents.forEach((i) =>
      batch.set(doc(db, 'incidents', i.id), { ...i, createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
    );
    seed.nearMissEvents.forEach((n) =>
      batch.set(doc(db, 'nearMissEvents', n.id), { ...n, createdAt: serverTimestamp() })
    );
    seed.behaviourEvents.forEach((b) =>
      batch.set(doc(db, 'behaviourEvents', b.id), { ...b, createdAt: serverTimestamp() })
    );
    seed.pedestrianConflicts.forEach((p) =>
      batch.set(doc(db, 'pedestrianConflicts', p.id), { ...p, createdAt: serverTimestamp() })
    );
    const importId = makeId('imp');
    const total =
      seed.roadSegments.length +
      seed.cameraSources.length +
      seed.incidents.length +
      seed.nearMissEvents.length +
      seed.behaviourEvents.length +
      seed.pedestrianConflicts.length;
    batch.set(doc(db, 'dataImports', importId), {
      id: importId,
      fileName: 'roadguard-synthetic-sample-v1.json',
      dataType: 'sample_seed',
      recordCount: total,
      status: 'completed',
      summary: 'Loaded explicitly labeled synthetic test dataset (6 corridors, 3 camera entries, 3 incidents, 3 near-misses, 3 behaviour events, 2 pedestrian conflicts).',
      orgId: ORG_ID,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
    try {
      await batch.commit();
      await writeAuditLog('LOAD_SAMPLE_DATASET', ORG_ID, `Seeded ${total} labeled synthetic records`);
      await pushNotification('Sample test dataset loaded', `${total} explicitly labeled synthetic records are now persisted in Firestore.`, 'data_source', 'info');
      await loadOrgCollections(role);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'batch:sample_seed');
    }
  }, [user, canEdit, role, loadOrgCollections, writeAuditLog, pushNotification]);

  const createIncident: ContextValue['createIncident'] = useCallback(async (data) => {
    if (!user) throw new Error('Sign in required.');
    const id = makeId('inc');
    const payload = {
      ...data,
      id,
      title: data.title.slice(0, 180),
      description: data.description.slice(0, 2000),
      locationLabel: data.locationLabel.slice(0, 180),
      orgId: ORG_ID,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'incidents', id), payload);
      setIncidents((prev) => [{ ...payload, createdAt: new Date(), updatedAt: new Date() }, ...prev]);
      await writeAuditLog('CREATE_INCIDENT', id, data.title);
      await pushNotification('Incident reported', `${data.title} (${data.severity})`, 'incident_reported', data.severity === 'critical' ? 'critical' : 'warning');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `incidents/${id}`);
    }
  }, [user, writeAuditLog, pushNotification]);

  const updateIncident: ContextValue['updateIncident'] = useCallback(async (id, patch) => {
    if (!user) throw new Error('Sign in required.');
    try {
      await updateDoc(doc(db, 'incidents', id), { ...patch, updatedAt: serverTimestamp() });
      setIncidents((prev) => prev.map((inc) => (inc.id === id ? { ...inc, ...patch, updatedAt: new Date() } : inc)));
      await writeAuditLog('UPDATE_INCIDENT', id, JSON.stringify(patch));
      if (patch.humanVerified === true) {
        await pushNotification('Incident verified', `Incident ${id} received human verification.`, 'incident_verified', 'info');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `incidents/${id}`);
    }
  }, [user, writeAuditLog, pushNotification]);

  const createRoadSegment: ContextValue['createRoadSegment'] = useCallback(async (data) => {
    if (!user) throw new Error('Sign in required.');
    const id = makeId('seg');
    const payload = stripUndefined({
      ...data,
      id,
      name: data.name.slice(0, 160),
      corridor: data.corridor.slice(0, 120),
      region: data.region.slice(0, 120),
      ...(data.weatherCondition !== undefined ? { weatherCondition: data.weatherCondition.slice(0, 80) } : {}),
      orgId: ORG_ID,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    try {
      await setDoc(doc(db, 'roadSegments', id), payload);
      setRoadSegments((prev) => [{ ...payload, createdAt: new Date(), updatedAt: new Date() }, ...prev]);
      await writeAuditLog('CREATE_SEGMENT', id, data.name);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `roadSegments/${id}`);
    }
  }, [user, writeAuditLog]);

  const updateRoadSegment: ContextValue['updateRoadSegment'] = useCallback(async (id, patch) => {
    if (!user) throw new Error('Sign in required.');
    const safePatch = stripUndefined({
      ...patch,
      ...(patch.weatherCondition !== undefined ? { weatherCondition: patch.weatherCondition.slice(0, 80) } : {}),
      updatedAt: serverTimestamp(),
    });
    try {
      await updateDoc(doc(db, 'roadSegments', id), safePatch);
      setRoadSegments((prev) => prev.map((s) => (s.id === id ? { ...s, ...stripUndefined(patch), updatedAt: new Date() } : s)));
      await writeAuditLog('UPDATE_SEGMENT', id, Object.keys(patch).join(', '));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `roadSegments/${id}`);
    }
  }, [user, writeAuditLog]);

  const deleteRoadSegment = useCallback(async (id: string) => {
    if (!user) throw new Error('Sign in required.');
    try {
      await deleteDoc(doc(db, 'roadSegments', id));
      setRoadSegments((prev) => prev.filter((s) => s.id !== id));
      await writeAuditLog('DELETE_SEGMENT', id, 'Removed road segment');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `roadSegments/${id}`);
    }
  }, [user, writeAuditLog]);

  const createCamera: ContextValue['createCamera'] = useCallback(async (data) => {
    if (!user) throw new Error('Sign in required.');
    const id = makeId('cam');
    const payload = stripUndefined({
      ...data,
      id,
      name: data.name.slice(0, 140),
      segmentId: data.segmentId.slice(0, 128),
      orgId: ORG_ID,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    try {
      await setDoc(doc(db, 'cameraSources', id), payload);
      setCameras((prev) => [{ ...payload, createdAt: new Date(), updatedAt: new Date() }, ...prev]);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `cameraSources/${id}`);
    }
  }, [user]);

  const createNearMissEvent: ContextValue['createNearMissEvent'] = useCallback(async (data) => {
    if (!user) throw new Error('Sign in required.');
    const id = makeId('nm');
    const payload = stripUndefined({
      ...data,
      id,
      locationLabel: data.locationLabel.slice(0, 160),
      participantsSummary: data.participantsSummary.slice(0, 240),
      explanation: data.explanation.slice(0, 1200),
      ...(data.recommendedAction !== undefined ? { recommendedAction: data.recommendedAction.slice(0, 600) } : {}),
      ttcSeconds: Math.max(0, Math.min(600, data.ttcSeconds)),
      cpaMeters: Math.max(0, Math.min(1000, data.cpaMeters)),
      orgId: ORG_ID,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
    try {
      await setDoc(doc(db, 'nearMissEvents', id), payload);
      setNearMissEvents((prev) => [{ ...payload, createdAt: new Date() }, ...prev]);
      await pushNotification('Near-miss event recorded', `${data.participantsSummary} — ${data.ttcSeconds >= 600 ? 'No hit' : `TTC ${data.ttcSeconds}s`}`, 'near_miss', data.severity === 'critical' ? 'critical' : 'warning');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `nearMissEvents/${id}`);
    }
  }, [user, pushNotification]);

  const createBehaviourEvent: ContextValue['createBehaviourEvent'] = useCallback(async (data) => {
    if (!user) throw new Error('Sign in required.');
    const id = makeId('bh');
    const payload = stripUndefined({
      ...data,
      id,
      locationLabel: data.locationLabel.slice(0, 160),
      objectId: data.objectId.slice(0, 60),
      evidence: data.evidence.slice(0, 800),
      orgId: ORG_ID,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
    try {
      await setDoc(doc(db, 'behaviourEvents', id), payload);
      setBehaviourEvents((prev) => [{ ...payload, createdAt: new Date() }, ...prev]);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `behaviourEvents/${id}`);
    }
  }, [user]);

  const toggleBehaviourReviewed = useCallback(async (id: string, reviewed: boolean) => {
    try {
      await updateDoc(doc(db, 'behaviourEvents', id), { reviewed });
      setBehaviourEvents((prev) => prev.map((e) => (e.id === id ? { ...e, reviewed } : e)));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `behaviourEvents/${id}`);
    }
  }, []);

  const createPedestrianConflict: ContextValue['createPedestrianConflict'] = useCallback(async (data) => {
    if (!user) throw new Error('Sign in required.');
    const id = makeId('ped');
    const payload = stripUndefined({
      ...data,
      id,
      crossingLabel: data.crossingLabel.slice(0, 160),
      recommendedIntervention: data.recommendedIntervention.slice(0, 500),
      orgId: ORG_ID,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
    try {
      await setDoc(doc(db, 'pedestrianConflicts', id), payload);
      setPedestrianConflicts((prev) => [{ ...payload, createdAt: new Date() }, ...prev]);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `pedestrianConflicts/${id}`);
    }
  }, [user]);

  const saveSimulationScenario: ContextValue['saveSimulationScenario'] = useCallback(async (data) => {
    if (!user) throw new Error('Sign in required.');
    const id = makeId('sim');
    const payload = stripUndefined({
      ...data,
      id,
      name: data.name.slice(0, 160),
      summary: data.summary.slice(0, 800),
      orgId: ORG_ID,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
    try {
      await setDoc(doc(db, 'simulationScenarios', id), payload);
      setScenarios((prev) => [{ ...payload, createdAt: new Date() }, ...prev]);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `simulationScenarios/${id}`);
    }
  }, [user]);

  const logAgentExecution: ContextValue['logAgentExecution'] = useCallback(async (data) => {
    if (!user) return;
    const id = makeId('ag');
    const payload = stripUndefined({
      ...data,
      id,
      agentName: data.agentName.slice(0, 100),
      inputSource: data.inputSource.slice(0, 160),
      modelUsed: data.modelUsed.slice(0, 80),
      durationMs: Math.max(0, Math.round(data.durationMs)),
      outputSummary: data.outputSummary.slice(0, 1200),
      ...(data.errorMessage ? { errorMessage: data.errorMessage.slice(0, 600) } : {}),
      orgId: ORG_ID,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
    try {
      await setDoc(doc(db, 'agentExecutions', id), payload);
      setAgentExecutions((prev) => [{ ...payload, createdAt: new Date() }, ...prev]);
    } catch (err) {
      console.error('Failed to persist agent log:', err);
    }
  }, [user]);

  const markNotificationRead = useCallback(async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${id}`);
    }
  }, []);

  const saveRiskConfig: ContextValue['saveRiskConfig'] = useCallback(async (cfg) => {
    if (!user) throw new Error('Sign in required.');
    const payload = {
      ...cfg,
      id: 'default',
      updatedBy: user.uid,
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'riskConfig', 'default'), payload);
      setRiskConfig({ ...payload, updatedAt: new Date() });
      await writeAuditLog('UPDATE_RISK_WEIGHTS', 'riskConfig/default', JSON.stringify(cfg));
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'riskConfig/default');
    }
  }, [user, writeAuditLog]);

  const recordDataImport: ContextValue['recordDataImport'] = useCallback(async (entry) => {
    if (!user) return;
    const id = makeId('imp');
    const payload = stripUndefined({
      ...entry,
      id,
      fileName: entry.fileName.slice(0, 200),
      summary: entry.summary.slice(0, 600),
      orgId: ORG_ID,
      createdBy: user.uid,
      createdAt: serverTimestamp(),
    });
    try {
      await setDoc(doc(db, 'dataImports', id), payload);
      setDataImports((prev) => [{ ...payload, createdAt: new Date() }, ...prev]);
    } catch (err) {
      console.error('Failed to record import:', err);
    }
  }, [user]);

  return (
    <RoadguardContext.Provider
      value={{
        user,
        profile,
        role,
        authReady,
        loadingData,
        dataError,
        theme,
        toggleTheme,
        region,
        setRegion,
        signIn,
        signOut,
        refreshAll,
        health,
        refreshHealth,
        roadSegments,
        cameras,
        incidents,
        nearMissEvents,
        behaviourEvents,
        pedestrianConflicts,
        scenarios,
        agentExecutions,
        notifications,
        dataImports,
        auditLogs,
        riskConfig,
        canEdit,
        isAuthority,
        isAdmin,
        seedSampleDataset,
        createIncident,
        updateIncident,
        createRoadSegment,
        updateRoadSegment,
        deleteRoadSegment,
        createCamera,
        createNearMissEvent,
        createBehaviourEvent,
        toggleBehaviourReviewed,
        createPedestrianConflict,
        saveSimulationScenario,
        logAgentExecution,
        markNotificationRead,
        saveRiskConfig,
        recordDataImport,
        writeAuditLog,
        pushNotification,
      }}
    >
      {children}
    </RoadguardContext.Provider>
  );
}

export function useRoadguard() {
  const ctx = useContext(RoadguardContext);
  if (!ctx) throw new Error('useRoadguard must be used inside RoadguardProvider');
  return ctx;
}
