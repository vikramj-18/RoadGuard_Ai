import { useState } from 'react';
import { Camera, Eye, Plus, Video } from 'lucide-react';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  AlertBanner,
  EmptyNotice,
  FIELD_CLASS,
  FilterBar,
  Panel,
  PanelHeader,
  PrimaryButton,
  SecondaryButton,
  SectionTitle,
  StatusLabel,
} from '../components/ui/Primitives.tsx';
import { SAMPLE_IMAGES } from '../types.ts';

interface FrameDetection {
  id: string;
  label: string;
  category: string;
  confidence: number;
  x: number;
  y: number;
  width: number;
  height: number;
  movementNote: string;
}

interface PerceptionOutput {
  vehicleCount: number;
  pedestrianCount: number;
  cyclistCount: number;
  roadSurface: string;
  lightingCondition: string;
  sceneSummary: string;
  detections: FrameDetection[];
  potentialConflicts: string[];
}

export function LiveTrafficView() {
  const { cameras, roadSegments, canEdit, createCamera, logAgentExecution } = useRoadguard();
  const [selectedFrame, setSelectedFrame] = useState<'intersection' | 'highway' | 'crossing'>('intersection');
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<PerceptionOutput | null>(null);
  const [hoveredDetId, setHoveredDetId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<'rtsp_stream' | 'http_mjpeg' | 'uploaded_video'>('rtsp_stream');
  const [newSegment, setNewSegment] = useState('');
  const [imgFailed, setImgFailed] = useState(false);

  const frameUrl = SAMPLE_IMAGES[selectedFrame];
  const frameLabel =
    selectedFrame === 'intersection'
      ? 'Sample Urban Four-Way Intersection Frame'
      : selectedFrame === 'highway'
        ? 'Sample Expressway Gantry Frame'
        : 'Sample Urban Pedestrian Crosswalk Frame';

  const handleAnalyzeSampleFrame = async () => {
    setAnalyzing(true);
    setError(null);
    setResult(null);
    const started = Date.now();
    try {
      const resp = await fetch(frameUrl);
      if (!resp.ok) {
        throw new Error(`Could not load reference frame (${resp.status}).`);
      }
      const blob = await resp.blob();
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to encode sample frame'));
        reader.readAsDataURL(blob);
      });

      const res = await apiFetch<{
        status: 'completed' | 'failed';
        durationMs: number;
        modelUsed: string;
        outputSummary: string;
        structuredOutput?: PerceptionOutput;
        errorMessage?: string;
      }>('/api/agents/analyze-frame', {
        method: 'POST',
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: 'image/jpeg',
          locationLabel: frameLabel,
        }),
      });

      await logAgentExecution({
        agentName: 'Traffic Perception Agent',
        status: res.status,
        durationMs: res.durationMs,
        inputSource: frameLabel,
        outputSummary: res.outputSummary,
        errorMessage: res.errorMessage,
        modelUsed: res.modelUsed,
      });

      if (res.structuredOutput) {
        setResult(res.structuredOutput);
      } else if (res.errorMessage) {
        setError(res.errorMessage);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Frame perception failed.';
      setError(msg);
      await logAgentExecution({
        agentName: 'Traffic Perception Agent',
        status: 'failed',
        durationMs: Date.now() - started,
        inputSource: frameLabel,
        outputSummary: 'Perception analysis failed.',
        errorMessage: msg,
        modelUsed: 'gemini-helium',
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleAddCamera = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setError(null);
    const seg = roadSegments.find((s) => s.id === newSegment) || roadSegments[0];
    try {
      await createCamera({
        name: newName.trim(),
        segmentId: seg?.id || 'seg-unassigned',
        lat: seg?.lat ?? 11.0168,
        lng: seg?.lng ?? 76.9558,
        sourceType: newType,
        status: 'unconfigured',
        calibrated: false,
      });
      setNewName('');
      setShowAdd(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save camera source.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Live Traffic Intelligence"
        subtitle="Camera stream registry with honest connection states and single-frame multimodal scene inspection via the Traffic Perception Agent."
        action={
          canEdit ? (
            <PrimaryButton onClick={() => setShowAdd((v) => !v)}>
              <Plus className="w-3.5 h-3.5" />
              Register Camera Source
            </PrimaryButton>
          ) : undefined
        }
      />

      {showAdd && (
        <Panel className="rg-scale-in">
          <PanelHeader title="Register Camera Source" subtitle="Unconfigured sources are saved honestly until live ingestion is connected" />
          <form onSubmit={(e) => void handleAddCamera(e)} className="p-5 grid sm:grid-cols-4 gap-4 items-end">
            <label className="sm:col-span-2 space-y-1.5 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Camera Label</span>
              <input
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Ring Road North Gantry 2"
                className={FIELD_CLASS}
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Source Type</span>
              <select value={newType} onChange={(e) => setNewType(e.target.value as typeof newType)} className={FIELD_CLASS}>
                <option value="rtsp_stream">RTSP Stream</option>
                <option value="http_mjpeg">HTTP MJPEG</option>
                <option value="uploaded_video">Uploaded Video</option>
              </select>
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Corridor</span>
              <select value={newSegment} onChange={(e) => setNewSegment(e.target.value)} className={FIELD_CLASS}>
                {roadSegments.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
                {roadSegments.length === 0 && <option value="seg-unassigned">Unassigned</option>}
              </select>
            </label>
            <div className="sm:col-span-4 flex gap-2 justify-end pt-1">
              <SecondaryButton type="button" onClick={() => setShowAdd(false)}>Cancel</SecondaryButton>
              <PrimaryButton type="submit">Save Source</PrimaryButton>
            </div>
          </form>
        </Panel>
      )}

      {/* Sample Frame Perception Inspector */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <Panel className="lg:col-span-8 flex flex-col">
          <PanelHeader
            title="Reference Scene Inspector (Non-Live)"
            subtitle="Configure CV_SERVICE_URL for continuous RTSP YOLO/OpenCV ingestion."
            icon={<Video className="w-4 h-4" />}
            action={
              <PrimaryButton onClick={() => void handleAnalyzeSampleFrame()} disabled={analyzing}>
                <Eye className="w-3.5 h-3.5" />
                {analyzing ? 'Inspecting Frame...' : 'Run Perception Agent'}
              </PrimaryButton>
            }
          />
          <div className="p-5 space-y-4 flex-1 flex flex-col">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <FilterBar
                ariaLabel="Choose reference traffic frame"
                value={selectedFrame}
                onChange={(next) => {
                  setSelectedFrame(next);
                  setResult(null);
                  setError(null);
                  setImgFailed(false);
                }}
                options={[
                  { value: 'intersection', label: 'Urban Intersection' },
                  { value: 'highway', label: 'Expressway Gantry' },
                  { value: 'crossing', label: 'Crosswalk' },
                ]}
              />
              <div className="flex items-center gap-3 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 border-2 border-[#39A9FF] rounded-xs" /> Vehicle</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 border-2 border-[#FFB84D] rounded-xs" /> Pedestrian</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 border-2 border-[#26D9C8] rounded-xs" /> Cyclist</span>
              </div>
            </div>

            <div className="relative rounded-xl overflow-hidden border border-slate-200 dark:border-[#1E2D44] bg-[#080D18] aspect-video flex items-center justify-center">
              {!imgFailed ? (
                <img
                  src={frameUrl}
                  alt={frameLabel}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover block"
                />
              ) : (
                <div className="text-center text-xs text-slate-400 p-6">
                  <Video className="w-6 h-6 mx-auto mb-2 text-slate-500" />
                  Reference frame could not be loaded: {frameLabel}
                </div>
              )}

              {analyzing && (
                <div className="absolute inset-0 bg-[#080D18]/55 backdrop-blur-[2px] flex items-center justify-center">
                  <div className="px-4 py-2.5 rounded-lg bg-[#101827]/95 border border-[#39A9FF]/40 text-xs text-slate-100 flex items-center gap-2.5 shadow-xl">
                    <span className="w-3.5 h-3.5 rounded-full border-2 border-[#39A9FF] border-t-transparent animate-spin" aria-hidden="true" />
                    Inspecting scene geometry with Traffic Perception Agent...
                  </div>
                </div>
              )}

              {result?.detections?.map((det) => {
                const isHovered = det.id === hoveredDetId;
                return (
                  <div
                    key={det.id}
                    style={{
                      left: `${Math.max(0, Math.min(92, det.x))}%`,
                      top: `${Math.max(0, Math.min(92, det.y))}%`,
                      width: `${Math.max(5, Math.min(40, det.width))}%`,
                      height: `${Math.max(5, Math.min(40, det.height))}%`,
                    }}
                    className={`absolute border-2 rounded-xs transition-opacity pointer-events-none ${
                      det.category === 'pedestrian'
                        ? 'border-[#FFB84D]'
                        : det.category === 'cyclist'
                          ? 'border-[#26D9C8]'
                          : 'border-[#39A9FF]'
                    } ${hoveredDetId && !isHovered ? 'opacity-30' : 'opacity-100'}`}
                  >
                    <span className="inline-block -mt-5 px-1.5 py-0.5 bg-[#080D18]/90 text-[10px] font-mono text-white whitespace-nowrap rounded-xs">
                      {det.id} · {Math.round(det.confidence)}%
                    </span>
                  </div>
                );
              })}
            </div>

            {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}
          </div>
        </Panel>

        <Panel className="lg:col-span-4 flex flex-col">
          <PanelHeader title="Perception Output" subtitle="Uncalibrated multimodal observations" />
          <div className="p-5 flex-1 overflow-y-auto">
            {analyzing ? (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-16 rounded-lg rg-skeleton" />
                  ))}
                </div>
                <div className="h-16 rounded-lg rg-skeleton" />
                <div className="h-24 rounded-lg rg-skeleton" />
              </div>
            ) : !result ? (
              <EmptyNotice
                icon={<Eye className="w-5 h-5" />}
                title="Awaiting frame inspection"
                description="Click Run Perception Agent to analyze the selected reference frame on the server and overlay detected road users."
              />
            ) : (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44]">
                    <p className="text-[11px] text-slate-500">Vehicles</p>
                    <p className="mt-1 text-xl font-mono font-semibold tabular-nums text-[#0284c7] dark:text-[#39A9FF]">{result.vehicleCount}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44]">
                    <p className="text-[11px] text-slate-500">Pedestrians</p>
                    <p className="mt-1 text-xl font-mono font-semibold tabular-nums text-[#d97706] dark:text-[#FFB84D]">{result.pedestrianCount}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44]">
                    <p className="text-[11px] text-slate-500">Cyclists</p>
                    <p className="mt-1 text-xl font-mono font-semibold tabular-nums text-[#0d9488] dark:text-[#26D9C8]">{result.cyclistCount}</p>
                  </div>
                </div>
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{result.sceneSummary}</p>
                <div className="text-[11px] text-slate-500 pb-3 border-b border-slate-100 dark:border-[#1E2D44]">
                  Surface: {result.roadSurface} · Lighting: {result.lightingCondition} · Uncalibrated
                </div>
                {result.detections?.length > 0 && (
                  <div className="space-y-1">
                    <p className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">Detected Objects (hover to highlight)</p>
                    <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1E2D44]">
                      {result.detections.map((d) => (
                        <div
                          key={d.id}
                          onMouseEnter={() => setHoveredDetId(d.id)}
                          onMouseLeave={() => setHoveredDetId(null)}
                          className="py-2 flex items-center justify-between gap-2 hover:bg-slate-50 dark:hover:bg-[#182538]/60 px-1.5 rounded transition-colors cursor-default"
                        >
                          <div className="min-w-0">
                            <p className="font-mono font-medium truncate">{d.id} · {d.label}</p>
                            <p className="text-[10px] text-slate-500 truncate">{d.movementNote}</p>
                          </div>
                          <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                            {Math.round(d.confidence)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {result.potentialConflicts?.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-[#1E2D44]">
                    <p className="font-semibold text-[#d97706] dark:text-[#FFB84D]">Conflict Observations</p>
                    {result.potentialConflicts.map((c, idx) => (
                      <p key={idx} className="text-slate-600 dark:text-slate-300 leading-relaxed">· {c}</p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Camera Registry Table */}
      <Panel className="overflow-hidden">
        <PanelHeader
          title="Registered Camera Sources"
          icon={<Camera className="w-4 h-4" />}
          action={<span className="text-xs font-mono text-slate-500 tabular-nums">{cameras.length} registered</span>}
        />
        {cameras.length === 0 ? (
          <div className="p-6">
            <EmptyNotice
              icon={<Camera className="w-5 h-5" />}
              title="No camera sources registered"
              description="Register an RTSP, HTTP MJPEG, or uploaded video source above. Unconfigured streams are never falsely displayed as live."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#101827] text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="text-left font-medium px-5 py-3">Name</th>
                  <th className="text-left font-medium px-4 py-3">Source Type</th>
                  <th className="text-left font-medium px-4 py-3">Status</th>
                  <th className="text-left font-medium px-4 py-3">Calibration</th>
                  <th className="text-right font-medium px-5 py-3">Coordinates</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E2D44]">
                {cameras.map((cam) => (
                  <tr key={cam.id} className="hover:bg-slate-50 dark:hover:bg-[#182538]/50 transition-colors">
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{cam.name}</td>
                    <td className="px-4 py-3 text-slate-500 capitalize">{cam.sourceType.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-3">
                      <StatusLabel
                        status={
                          cam.status === 'active'
                            ? 'active'
                            : cam.status === 'sample_media'
                              ? 'sample_media'
                              : cam.status === 'disconnected'
                                ? 'offline'
                                : 'unconfigured'
                        }
                        label={cam.status === 'disconnected' ? 'Disconnected' : undefined}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <StatusLabel status={cam.calibrated ? 'calibrated' : 'uncalibrated'} />
                    </td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-500">
                      {cam.lat.toFixed(4)}, {cam.lng.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
