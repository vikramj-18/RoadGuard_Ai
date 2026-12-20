import { useState } from 'react';
import { AlertTriangle, Calculator, Save, Upload } from 'lucide-react';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { extractVideoKeyframe } from '../lib/exportUtils.ts';
import {
  AlertBanner,
  EmptyNotice,
  FIELD_CLASS,
  Panel,
  PanelHeader,
  PrimaryButton,
  RiskLabel,
  SecondaryButton,
  SectionTitle,
  StatusLabel,
} from '../components/ui/Primitives.tsx';
import { formatTimestamp } from '../types.ts';

interface TTCResponse {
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

const PRESETS = [
  { label: 'T-Bone Crossing', ax: -18, ay: 0, avx: 11.5, avy: 0, bx: 4, by: -15, bvx: 0, bvy: 8.8, bType: 'vehicle' as const },
  { label: 'Head-On Risk', ax: -24, ay: 0.5, avx: 12, avy: 0, bx: 24, by: -0.5, bvx: -11, bvy: 0, bType: 'vehicle' as const },
  { label: 'Pedestrian Conflict', ax: -20, ay: 0, avx: 10, avy: 0, bx: 2, by: -3.2, bvx: 0, bvy: 1.4, bType: 'pedestrian' as const },
  { label: 'Safe Passing', ax: -20, ay: -4, avx: 12, avy: 0, bx: -15, by: 6, bvx: 10, bvy: 0, bType: 'vehicle' as const },
];

export function CollisionPredictionView() {
  const { nearMissEvents, roadSegments, canEdit, createNearMissEvent, recordDataImport, logAgentExecution } = useRoadguard();

  const [ax, setAx] = useState(-18);
  const [ay, setAy] = useState(0);
  const [avx, setAvx] = useState(11.5);
  const [avy, setAvy] = useState(0);
  const [bx, setBx] = useState(4);
  const [by, setBy] = useState(-15);
  const [bvx, setBvx] = useState(0);
  const [bvy, setBvy] = useState(8.8);
  const [bType, setBType] = useState<'vehicle' | 'pedestrian' | 'cyclist'>('vehicle');
  const [calibrated, setCalibrated] = useState(false);

  const [ttcResult, setTtcResult] = useState<TTCResponse | null>(null);
  const [computing, setComputing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const applyPreset = (p: (typeof PRESETS)[number]) => {
    setAx(p.ax);
    setAy(p.ay);
    setAvx(p.avx);
    setAvy(p.avy);
    setBx(p.bx);
    setBy(p.by);
    setBvx(p.bvx);
    setBvy(p.bvy);
    setBType(p.bType);
    setTtcResult(null);
  };

  const handleCompute = async () => {
    setComputing(true);
    setError(null);
    try {
      const res = await apiFetch<TTCResponse>('/api/math/ttc', {
        method: 'POST',
        body: JSON.stringify({
          actorA: { id: 'A-1', label: 'Vehicle A', x: ax, y: ay, vx: avx, vy: avy, type: 'vehicle' },
          actorB: {
            id: 'B-1',
            label: bType === 'pedestrian' ? 'Pedestrian B' : bType === 'cyclist' ? 'Cyclist B' : 'Vehicle B',
            x: bx,
            y: by,
            vx: bvx,
            vy: bvy,
            type: bType,
          },
          calibrated,
          collisionRadiusMeters: 2.6,
          horizonSeconds: 8,
        }),
      });
      setTtcResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'TTC calculation failed');
    } finally {
      setComputing(false);
    }
  };

  const handleSaveResult = async () => {
    if (!ttcResult || !canEdit) return;
    setError(null);
    setUploadStatus(null);
    try {
      const noCollision = ttcResult.ttcSeconds === null;
      await createNearMissEvent({
        segmentId: roadSegments[0]?.id,
        locationLabel: roadSegments[0]?.name || 'Custom Trajectory Study',
        eventType: bType === 'pedestrian' ? 'pedestrian_near_miss' : bType === 'cyclist' ? 'cyclist_conflict' : 't_bone_conflict',
        severity: ttcResult.severity,
        ttcSeconds: noCollision ? 600 : (ttcResult.ttcSeconds ?? 600),
        cpaMeters: ttcResult.closestPointDistanceMeters,
        relativeSpeedKmh: ttcResult.relativeSpeedKmh,
        collisionRiskPct: ttcResult.collisionRiskPct,
        confidence: calibrated ? 86 : 62,
        calibrated: ttcResult.calibrated,
        participantsSummary: `${ttcResult.actorA} × ${ttcResult.actorB}`,
        explanation: noCollision
          ? `No collision within 8s horizon (closest approach ${ttcResult.closestPointDistanceMeters}${ttcResult.calibrated ? 'm' : 'u'} at t=${ttcResult.timeToClosestApproachSec}s). ${ttcResult.assumptions}`
          : ttcResult.assumptions,
        recommendedAction:
          ttcResult.severity === 'critical' || ttcResult.severity === 'high'
            ? 'Review signal clearance timing and approach visibility in Digital Twin Simulator.'
            : 'Continue routine corridor monitoring.',
        sourceType: 'kinematic_calc',
      });
      setUploadStatus('Near-miss calculation persisted to Firestore.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed saving near-miss event.');
    }
  };

  const handleFrameUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadStatus(null);
    setError(null);
    const started = Date.now();
    try {
      if (file.type.startsWith('image/') && file.size > 7 * 1024 * 1024) {
        throw new Error('Image exceeds the 7 MB limit for multimodal Perception Agent inspection.');
      }
      const formData = new FormData();
      formData.append('file', file);
      const uploaded = await apiFetch<{ originalName: string; sizeBytes: number; mimeType: string }>('/api/uploads/media', {
        method: 'POST',
        body: formData,
      });

      let detail = `Validated & staged ${uploaded.originalName} (${(uploaded.sizeBytes / 1024).toFixed(1)} KB).`;
      let frameDataUrl: string | null = null;
      let frameMime: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg';

      if (file.type.startsWith('image/')) {
        frameDataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('Failed reading image file'));
          reader.readAsDataURL(file);
        });
        frameMime = (file.type === 'image/png' || file.type === 'image/webp') ? file.type : 'image/jpeg';
      } else if (file.type.startsWith('video/')) {
        const frame = await extractVideoKeyframe(file);
        frameDataUrl = frame.dataUrl;
        frameMime = 'image/jpeg';
        detail += ` Extracted video keyframe (${frame.width}×${frame.height} @ ${frame.timestampSec}s).`;
      }

      if (frameDataUrl) {
        try {
          const aiRes = await apiFetch<{ status: 'completed' | 'failed'; durationMs: number; modelUsed: string; outputSummary: string; errorMessage?: string }>('/api/agents/analyze-frame', {
            method: 'POST',
            body: JSON.stringify({
              imageBase64: frameDataUrl,
              mimeType: frameMime,
              locationLabel: file.name,
            }),
          });
          await logAgentExecution({
            agentName: 'Traffic Perception Agent',
            status: aiRes.status,
            durationMs: aiRes.durationMs,
            inputSource: file.name,
            outputSummary: aiRes.outputSummary,
            errorMessage: aiRes.errorMessage,
            modelUsed: aiRes.modelUsed,
          });
          detail += ` Perception Agent: ${aiRes.outputSummary}`;
        } catch (aiErr) {
          const msg = aiErr instanceof Error ? aiErr.message : 'Perception Agent failed.';
          await logAgentExecution({
            agentName: 'Traffic Perception Agent',
            status: 'failed',
            durationMs: Date.now() - started,
            inputSource: file.name,
            outputSummary: 'Frame perception request failed.',
            errorMessage: msg,
            modelUsed: 'gemini-helium',
          });
          setError(`${detail} However, AI perception failed: ${msg}`);
        }
      }

      await recordDataImport({
        fileName: file.name,
        dataType: file.type.startsWith('video/') ? 'video' : 'image',
        recordCount: 1,
        status: 'completed',
        summary: detail,
      });
      setUploadStatus(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const selectedEvent = nearMissEvents.find((e) => e.id === selectedEventId) || nearMissEvents[0];
  const mapCoord = (v: number) => 150 + v * 3.8;

  // Closest point of approach markers on extrapolated plane
  const cpaA = ttcResult
    ? { x: ax + avx * ttcResult.timeToClosestApproachSec, y: ay + avy * ttcResult.timeToClosestApproachSec }
    : null;
  const cpaB = ttcResult
    ? { x: bx + bvx * ttcResult.timeToClosestApproachSec, y: by + bvy * ttcResult.timeToClosestApproachSec }
    : null;

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Collision & Near-Miss Prediction"
        subtitle="Mathematical Time-to-Collision (TTC) and Closest Point of Approach (CPA) solver with explicit uncertainty and calibration labeling."
        action={
          <label className="inline-flex items-center gap-2 px-4 py-2 min-h-[34px] text-xs font-medium rounded-lg border border-slate-300 dark:border-[#1E2D44] bg-white dark:bg-[#141F30] hover:bg-slate-50 dark:hover:bg-[#182538] transition-colors cursor-pointer whitespace-nowrap">
            <Upload className="w-3.5 h-3.5" />
            <span>{uploading ? 'Processing...' : 'Upload Video / Image'}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" onChange={(e) => void handleFrameUpload(e)} className="sr-only" />
          </label>
        }
      />

      {uploadStatus && <AlertBanner tone="success" message={uploadStatus} onDismiss={() => setUploadStatus(null)} />}
      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      {/* Interactive Kinematic TTC Solver */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <Panel className="lg:col-span-6 flex flex-col">
          <PanelHeader
            title="Kinematic Trajectory Solver"
            subtitle="Constant-velocity linear extrapolation"
            action={
              <label className="flex items-center gap-2 text-xs text-slate-500 cursor-pointer">
                <input
                  type="checkbox"
                  checked={calibrated}
                  onChange={(e) => setCalibrated(e.target.checked)}
                  className="accent-[#39A9FF]"
                />
                Homography Calibrated
              </label>
            }
          />
          <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500 mr-1">Presets:</span>
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-[#1E2D44] bg-slate-50 dark:bg-[#101827] text-slate-600 dark:text-slate-300 hover:border-[#39A9FF]/60 hover:text-[#0284c7] dark:hover:text-[#39A9FF] transition-colors cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid sm:grid-cols-2 gap-4 text-xs">
                <div className="space-y-2.5 p-3.5 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44]">
                  <p className="font-semibold text-[#0284c7] dark:text-[#39A9FF]">Actor A (Vehicle)</p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1"><span className="text-slate-500">X</span><input type="number" step="0.5" value={ax} onChange={(e) => setAx(Number(e.target.value))} className={`${FIELD_CLASS} font-mono py-1.5`} /></label>
                    <label className="space-y-1"><span className="text-slate-500">Y</span><input type="number" step="0.5" value={ay} onChange={(e) => setAy(Number(e.target.value))} className={`${FIELD_CLASS} font-mono py-1.5`} /></label>
                    <label className="space-y-1"><span className="text-slate-500">Vx (m/s)</span><input type="number" step="0.5" value={avx} onChange={(e) => setAvx(Number(e.target.value))} className={`${FIELD_CLASS} font-mono py-1.5`} /></label>
                    <label className="space-y-1"><span className="text-slate-500">Vy (m/s)</span><input type="number" step="0.5" value={avy} onChange={(e) => setAvy(Number(e.target.value))} className={`${FIELD_CLASS} font-mono py-1.5`} /></label>
                  </div>
                </div>

                <div className="space-y-2.5 p-3.5 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44]">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-[#d97706] dark:text-[#FFB84D]">Actor B</p>
                    <select value={bType} onChange={(e) => setBType(e.target.value as typeof bType)} className="text-[11px] bg-white dark:bg-[#141F30] border border-slate-300 dark:border-[#1E2D44] rounded px-1.5 py-0.5">
                      <option value="vehicle">Vehicle</option>
                      <option value="pedestrian">Pedestrian</option>
                      <option value="cyclist">Cyclist</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="space-y-1"><span className="text-slate-500">X</span><input type="number" step="0.5" value={bx} onChange={(e) => setBx(Number(e.target.value))} className={`${FIELD_CLASS} font-mono py-1.5`} /></label>
                    <label className="space-y-1"><span className="text-slate-500">Y</span><input type="number" step="0.5" value={by} onChange={(e) => setBy(Number(e.target.value))} className={`${FIELD_CLASS} font-mono py-1.5`} /></label>
                    <label className="space-y-1"><span className="text-slate-500">Vx (m/s)</span><input type="number" step="0.5" value={bvx} onChange={(e) => setBvx(Number(e.target.value))} className={`${FIELD_CLASS} font-mono py-1.5`} /></label>
                    <label className="space-y-1"><span className="text-slate-500">Vy (m/s)</span><input type="number" step="0.5" value={bvy} onChange={(e) => setBvy(Number(e.target.value))} className={`${FIELD_CLASS} font-mono py-1.5`} /></label>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <PrimaryButton onClick={() => void handleCompute()} disabled={computing}>
                  <Calculator className="w-3.5 h-3.5" />
                  {computing ? 'Computing...' : 'Calculate TTC & CPA'}
                </PrimaryButton>
                {ttcResult && canEdit && (
                  <SecondaryButton onClick={() => void handleSaveResult()}>
                    <Save className="w-3.5 h-3.5" />
                    Save Event to Database
                  </SecondaryButton>
                )}
              </div>
            </div>

            {ttcResult && (
              <div className="pt-4 mt-2 border-t border-slate-200 dark:border-[#1E2D44] space-y-3 rg-fade-in">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <p className="text-slate-500">TTC</p>
                    <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">
                      {ttcResult.ttcSeconds !== null ? `${ttcResult.ttcSeconds}s` : 'No hit'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">CPA Distance</p>
                    <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">
                      {ttcResult.closestPointDistanceMeters}{ttcResult.calibrated ? 'm' : 'u'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Rel. Speed</p>
                    <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums">
                      {ttcResult.relativeSpeedKmh}{ttcResult.calibrated ? ' km/h' : ' u*'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Risk Est.</p>
                    <p className="mt-0.5 font-mono text-lg font-semibold tabular-nums flex items-center gap-1.5">
                      {ttcResult.collisionRiskPct}%
                    </p>
                    <RiskLabel level={ttcResult.severity} />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {ttcResult.assumptions}
                </p>
              </div>
            )}
          </div>
        </Panel>

        <Panel className="lg:col-span-6 flex flex-col">
          <PanelHeader
            title="Extrapolated Trajectory Plane (8s Horizon)"
            action={<StatusLabel status={calibrated ? 'calibrated' : 'uncalibrated'} />}
          />
          <div className="p-5 flex-1 flex flex-col justify-between gap-3">
            <div className="flex-1 min-h-[280px] rounded-xl border border-slate-200 dark:border-[#1E2D44] bg-[#0B1220] flex items-center justify-center p-2">
              <svg viewBox="0 0 300 300" className="w-full max-w-[330px] h-auto" role="img" aria-label="2D actor trajectory projection plane">
                {[50, 100, 150, 200, 250].map((g) => (
                  <g key={g}>
                    <line x1={g} y1={0} x2={g} y2={300} stroke={g === 150 ? '#2b405f' : '#162336'} strokeWidth={g === 150 ? 1.2 : 1} />
                    <line x1={0} y1={g} x2={300} y2={g} stroke={g === 150 ? '#2b405f' : '#162336'} strokeWidth={g === 150 ? 1.2 : 1} />
                  </g>
                ))}
                <circle cx={150} cy={150} r={10} fill="#FF5268" fillOpacity={0.08} stroke="#FF5268" strokeDasharray="3 3" opacity="0.6" />
                {ttcResult ? (
                  <>
                    <polyline
                      fill="none"
                      stroke="#39A9FF"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      points={ttcResult.extrapolatedA.map((p) => `${mapCoord(p.x)},${mapCoord(-p.y)}`).join(' ')}
                    />
                    <polyline
                      fill="none"
                      stroke="#FFB84D"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      points={ttcResult.extrapolatedB.map((p) => `${mapCoord(p.x)},${mapCoord(-p.y)}`).join(' ')}
                    />
                    {cpaA && cpaB && (
                      <>
                        <line
                          x1={mapCoord(cpaA.x)}
                          y1={mapCoord(-cpaA.y)}
                          x2={mapCoord(cpaB.x)}
                          y2={mapCoord(-cpaB.y)}
                          stroke="#FF5268"
                          strokeWidth="1.5"
                          strokeDasharray="3 2"
                        />
                        <circle cx={mapCoord(cpaA.x)} cy={mapCoord(-cpaA.y)} r={3.5} fill="#39A9FF" stroke="#FFFFFF" strokeWidth="1" />
                        <circle cx={mapCoord(cpaB.x)} cy={mapCoord(-cpaB.y)} r={3.5} fill="#FFB84D" stroke="#FFFFFF" strokeWidth="1" />
                      </>
                    )}
                    <circle cx={mapCoord(ax)} cy={mapCoord(-ay)} r={5.5} fill="#39A9FF" stroke="#080D18" strokeWidth="1.5" />
                    <circle cx={mapCoord(bx)} cy={mapCoord(-by)} r={5.5} fill="#FFB84D" stroke="#080D18" strokeWidth="1.5" />
                  </>
                ) : (
                  <>
                    <circle cx={mapCoord(ax)} cy={mapCoord(-ay)} r={5.5} fill="#39A9FF" stroke="#080D18" strokeWidth="1.5" />
                    <circle cx={mapCoord(bx)} cy={mapCoord(-by)} r={5.5} fill="#FFB84D" stroke="#080D18" strokeWidth="1.5" />
                  </>
                )}
              </svg>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#39A9FF]" /> Actor A path</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#FFB84D]" /> Actor B path</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-3 border-t-2 border-dashed border-[#FF5268]" /> CPA gap / conflict envelope</span>
            </div>
          </div>
        </Panel>
      </div>

      {/* Stored Near-Miss Events & Inspector */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <Panel className="lg:col-span-7 overflow-hidden">
          <PanelHeader title="Persisted Near-Miss Events" subtitle={`${nearMissEvents.length} record(s)`} />
          {nearMissEvents.length === 0 ? (
            <div className="p-6">
              <EmptyNotice
                icon={<AlertTriangle className="w-5 h-5" />}
                title="No near-miss events stored"
                description="Run the kinematic solver above and click Save Event to Database, or load the labeled sample dataset."
              />
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1E2D44] max-h-96 overflow-y-auto">
              {nearMissEvents.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => setSelectedEventId(ev.id)}
                  className={`w-full text-left px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-[#182538]/60 transition-colors cursor-pointer ${
                    selectedEvent?.id === ev.id ? 'bg-[#39A9FF]/10' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate text-slate-900 dark:text-slate-100">{ev.participantsSummary}</span>
                    <RiskLabel level={ev.severity} />
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 font-mono tabular-nums">
                    TTC {ev.ttcSeconds >= 600 ? 'No hit' : `${ev.ttcSeconds}s`} · CPA {ev.cpaMeters}m · Risk {ev.collisionRiskPct}% · {ev.calibrated ? 'Calibrated' : 'Uncalibrated'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </Panel>

        <Panel className="lg:col-span-5">
          <PanelHeader title="Event Inspector" />
          <div className="p-5 text-xs">
            {!selectedEvent ? (
              <p className="text-slate-500">Select a near-miss event to inspect full uncertainty and recommendations.</p>
            ) : (
              <div className="space-y-3.5 rg-fade-in">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-slate-400">{selectedEvent.id}</span>
                  <RiskLabel level={selectedEvent.severity} />
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{selectedEvent.participantsSummary}</p>
                <p className="text-slate-500">
                  {selectedEvent.locationLabel} · {formatTimestamp(selectedEvent.createdAt)} · {selectedEvent.sourceType.replace(/_/g, ' ')}
                </p>
                <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-[#1E2D44]">
                  <div><p className="text-slate-500">TTC</p><p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">{selectedEvent.ttcSeconds >= 600 ? 'No hit' : `${selectedEvent.ttcSeconds}s`}</p></div>
                  <div><p className="text-slate-500">CPA</p><p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">{selectedEvent.cpaMeters}m</p></div>
                  <div><p className="text-slate-500">Confidence</p><p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">{selectedEvent.confidence}%</p></div>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{selectedEvent.explanation}</p>
                {selectedEvent.recommendedAction && (
                  <AlertBanner tone="info" message={`Recommended Action: ${selectedEvent.recommendedAction}`} />
                )}
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
