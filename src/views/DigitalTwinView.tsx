import { useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Cpu, Play, Save } from 'lucide-react';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  AlertBanner,
  EmptyNotice,
  FIELD_CLASS,
  getChartTheme,
  Panel,
  PanelHeader,
  PrimaryButton,
  SecondaryButton,
  SectionTitle,
  StatusLabel,
} from '../components/ui/Primitives.tsx';

interface SimOutput {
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

const SIM_PRESETS = [
  { name: 'School Zone Calming', volume: 95, ped: 180, speed: 30, green: 52, closed: false, crossing: true },
  { name: 'Peak Hour Surge', volume: 185, ped: 140, speed: 50, green: 38, closed: false, crossing: false },
  { name: 'Emergency Closure', volume: 100, ped: 60, speed: 40, green: 30, closed: true, crossing: true },
  { name: 'Night LPI Upgrade', volume: 70, ped: 110, speed: 40, green: 48, closed: false, crossing: true },
];

export function DigitalTwinView() {
  const { roadSegments, scenarios, theme, canEdit, health, saveSimulationScenario } = useRoadguard();
  const sumoStatus = health.find((h) => h.id === 'sumo_sim');
  const chart = getChartTheme(theme);

  const [selectedSegId, setSelectedSegId] = useState(roadSegments[0]?.id || '');
  const [name, setName] = useState('LPI + 40 km/h Speed Calming Scenario');
  const [trafficVolumePct, setTrafficVolumePct] = useState(115);
  const [pedestrianActivityPct, setPedestrianActivityPct] = useState(130);
  const [speedLimitKmh, setSpeedLimitKmh] = useState(40);
  const [signalGreenSec, setSignalGreenSec] = useState(42);
  const [roadClosed, setRoadClosed] = useState(false);
  const [hasPedestrianCrossing, setHasPedestrianCrossing] = useState(true);

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SimOutput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const selectedSeg = roadSegments.find((s) => s.id === selectedSegId) || roadSegments[0];

  const applyPreset = (p: (typeof SIM_PRESETS)[number]) => {
    setName(p.name);
    setTrafficVolumePct(p.volume);
    setPedestrianActivityPct(p.ped);
    setSpeedLimitKmh(p.speed);
    setSignalGreenSec(p.green);
    setRoadClosed(p.closed);
    setHasPedestrianCrossing(p.crossing);
    setResult(null);
  };

  const handleRun = async () => {
    setRunning(true);
    setError(null);
    setSavedMsg(null);
    try {
      const res = await apiFetch<SimOutput>('/api/math/simulate', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim() || 'Scenario Run',
          baselineRiskScore: selectedSeg?.riskScore ?? 65,
          baselineVolumeVehHr: selectedSeg?.trafficVolume ?? 1500,
          trafficVolumePct,
          pedestrianActivityPct,
          speedLimitKmh,
          signalGreenSec,
          roadClosed,
          hasPedestrianCrossing,
        }),
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setRunning(false);
    }
  };

  const handleSave = async () => {
    if (!result || !canEdit) return;
    setError(null);
    try {
      await saveSimulationScenario({
        name: name.trim() || 'Saved Scenario',
        segmentId: selectedSeg?.id,
        engineMode: result.engineMode,
        trafficVolumePct,
        pedestrianActivityPct,
        speedLimitKmh,
        signalGreenSec,
        roadClosed,
        hasPedestrianCrossing,
        baselineRiskScore: result.baselineRiskScore,
        simulatedRiskScore: result.simulatedRiskScore,
        estimatedConflicts: result.estimatedConflicts,
        avgDelaySec: result.avgDelaySec,
        congestionIndex: result.congestionIndex,
        summary: result.summary,
      });
      setSavedMsg(`Scenario "${name.trim() || 'Saved Scenario'}" persisted to comparison table.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save simulation scenario.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Digital Twin Simulator"
        subtitle={
          sumoStatus?.status === 'operational'
            ? 'Connected to local SUMO traffic simulator.'
            : 'SUMO binary is unavailable on this host. Running transparent computational fallback model (Greenshields speed-density + Webster signal delay). Simulated outputs are clearly distinguished from observed data.'
        }
        action={
          <StatusLabel
            status={sumoStatus?.status === 'operational' ? 'operational' : 'unavailable'}
            label={sumoStatus?.status === 'operational' ? 'SUMO Connected' : 'Fallback Kinematic Mode'}
          />
        }
      />

      {savedMsg && <AlertBanner tone="success" message={savedMsg} onDismiss={() => setSavedMsg(null)} />}
      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <Panel className="lg:col-span-5 flex flex-col">
          <PanelHeader title="Scenario Parameters" icon={<Cpu className="w-4 h-4" />} />
          <div className="p-5 space-y-4 text-xs flex-1 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {SIM_PRESETS.map((p) => (
                  <button
                    key={p.name}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-[#1E2D44] bg-slate-50 dark:bg-[#101827] text-slate-600 dark:text-slate-300 hover:border-[#39A9FF]/60 hover:text-[#0284c7] dark:hover:text-[#39A9FF] transition-colors cursor-pointer"
                  >
                    {p.name}
                  </button>
                ))}
              </div>

              <label className="block space-y-1.5">
                <span className="text-slate-500 font-medium">Scenario Name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} className={FIELD_CLASS} />
              </label>

              <label className="block space-y-1.5">
                <span className="text-slate-500 font-medium">Target Road Segment</span>
                <select value={selectedSegId} onChange={(e) => setSelectedSegId(e.target.value)} className={FIELD_CLASS}>
                  {roadSegments.map((s) => (
                    <option key={s.id} value={s.id}>{s.name} (Baseline {s.riskScore})</option>
                  ))}
                  {roadSegments.length === 0 && <option value="">Generic Corridor (Baseline 65)</option>}
                </select>
              </label>

              <div className="space-y-3.5 pt-1">
                <label className="block space-y-1">
                  <div className="flex justify-between"><span className="text-slate-600 dark:text-slate-300">Traffic Volume</span><span className="font-mono tabular-nums font-semibold">{trafficVolumePct}%</span></div>
                  <input type="range" min={20} max={250} value={trafficVolumePct} onChange={(e) => setTrafficVolumePct(Number(e.target.value))} className="w-full accent-[#39A9FF]" />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between"><span className="text-slate-600 dark:text-slate-300">Pedestrian Activity</span><span className="font-mono tabular-nums font-semibold">{pedestrianActivityPct}%</span></div>
                  <input type="range" min={0} max={300} value={pedestrianActivityPct} onChange={(e) => setPedestrianActivityPct(Number(e.target.value))} className="w-full accent-[#26D9C8]" />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between"><span className="text-slate-600 dark:text-slate-300">Speed Limit</span><span className="font-mono tabular-nums font-semibold">{speedLimitKmh} km/h</span></div>
                  <input type="range" min={20} max={100} step={5} value={speedLimitKmh} onChange={(e) => setSpeedLimitKmh(Number(e.target.value))} className="w-full accent-[#FFB84D]" />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between"><span className="text-slate-600 dark:text-slate-300">Signal Green Phase</span><span className="font-mono tabular-nums font-semibold">{signalGreenSec}s</span></div>
                  <input type="range" min={15} max={120} value={signalGreenSec} onChange={(e) => setSignalGreenSec(Number(e.target.value))} className="w-full accent-[#8B7CFF]" />
                </label>
              </div>

              <div className="flex flex-wrap gap-5 pt-1">
                <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input type="checkbox" checked={hasPedestrianCrossing} onChange={(e) => setHasPedestrianCrossing(e.target.checked)} className="accent-[#39A9FF]" />
                  Protected Crossing
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input type="checkbox" checked={roadClosed} onChange={(e) => setRoadClosed(e.target.checked)} className="accent-[#FF5268]" />
                  Close Segment
                </label>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-100 dark:border-[#1E2D44]">
              <PrimaryButton onClick={() => void handleRun()} disabled={running}>
                <Play className="w-3.5 h-3.5" />
                {running ? 'Running...' : 'Run Simulation'}
              </PrimaryButton>
              {result && canEdit && (
                <SecondaryButton onClick={() => void handleSave()}>
                  <Save className="w-3.5 h-3.5" />
                  Save Scenario
                </SecondaryButton>
              )}
            </div>
          </div>
        </Panel>

        <Panel className="lg:col-span-7 flex flex-col">
          <PanelHeader
            title="Simulated Outcome (Non-Observed)"
            action={
              <span className="text-[11px] font-mono text-slate-500">
                Engine: {sumoStatus?.status === 'operational' ? 'sumo' : 'fallback_kinematic'}
              </span>
            }
          />
          <div className="p-5 flex-1 flex flex-col justify-center">
            {running ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[0, 1, 2, 3].map((i) => <div key={i} className="h-20 rounded-lg rg-skeleton" />)}
                </div>
                <div className="h-56 rounded-lg rg-skeleton" />
              </div>
            ) : !result ? (
              <EmptyNotice
                icon={<Cpu className="w-5 h-5" />}
                title="Ready to run computational scenario"
                description="Pick a preset or adjust traffic volume, speed limits, signal phases, or protected crossing options and click Run Simulation."
              />
            ) : (
              <div className="space-y-5 rg-fade-in">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44]">
                    <p className="text-slate-500">Simulated Risk</p>
                    <p className="mt-1.5 text-xl font-mono font-semibold tabular-nums">
                      {result.simulatedRiskScore}
                      <span className={`ml-1.5 text-xs ${result.riskDelta <= 0 ? 'text-[#059669] dark:text-[#38D99B]' : 'text-[#e11d48] dark:text-[#FF5268]'}`}>
                        {result.riskDelta > 0 ? `+${result.riskDelta}` : result.riskDelta}
                      </span>
                    </p>
                  </div>
                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44]">
                    <p className="text-slate-500">Conflicts / hr</p>
                    <p className="mt-1.5 text-xl font-mono font-semibold tabular-nums">{result.estimatedConflicts}</p>
                  </div>
                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44]">
                    <p className="text-slate-500">Avg Delay</p>
                    <p className="mt-1.5 text-xl font-mono font-semibold tabular-nums">{result.avgDelaySec}s</p>
                  </div>
                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44]">
                    <p className="text-slate-500">Eff. Speed</p>
                    <p className="mt-1.5 text-xl font-mono font-semibold tabular-nums">{result.effectiveSpeedKmh} km/h</p>
                  </div>
                </div>

                <div className="h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={result.timeline}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                      <XAxis dataKey="minute" tickFormatter={(v) => `${v}m`} tick={{ fontSize: 11, fill: chart.axis }} />
                      <YAxis tick={{ fontSize: 11, fill: chart.axis }} />
                      <Tooltip contentStyle={chart.tooltipStyle} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Area type="monotone" dataKey="densityPct" name="Congestion %" stroke="#39A9FF" strokeWidth={2} fill="#39A9FF" fillOpacity={0.16} />
                      <Area type="monotone" dataKey="avgSpeedKmh" name="Speed km/h" stroke="#26D9C8" strokeWidth={2} fill="#26D9C8" fillOpacity={0.14} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pt-2 border-t border-slate-100 dark:border-[#1E2D44]">
                  {result.summary}
                </p>
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Saved Scenarios Comparison */}
      <Panel className="overflow-hidden">
        <PanelHeader title="Saved Scenario Comparisons" subtitle={`${scenarios.length} saved`} />
        {scenarios.length === 0 ? (
          <div className="p-6">
            <EmptyNotice
              title="No scenarios saved yet"
              description="Run a simulation above and click Save Scenario to compare multiple interventions side by side."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#101827] text-slate-500">
                <tr>
                  <th className="text-left font-medium px-5 py-3">Scenario</th>
                  <th className="text-left font-medium px-4 py-3">Engine</th>
                  <th className="text-right font-medium px-4 py-3">Baseline</th>
                  <th className="text-right font-medium px-4 py-3">Simulated</th>
                  <th className="text-right font-medium px-4 py-3">Delta</th>
                  <th className="text-right font-medium px-4 py-3">Conflicts/hr</th>
                  <th className="text-right font-medium px-5 py-3">Avg Delay</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E2D44]">
                {scenarios.map((s) => {
                  const delta = Number((s.simulatedRiskScore - s.baselineRiskScore).toFixed(1));
                  return (
                    <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-[#182538]/50 transition-colors">
                      <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">{s.name}</td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-500">{s.engineMode}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">{s.baselineRiskScore}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{s.simulatedRiskScore}</td>
                      <td className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${delta <= 0 ? 'text-[#059669] dark:text-[#38D99B]' : 'text-[#e11d48] dark:text-[#FF5268]'}`}>
                        {delta > 0 ? `+${delta}` : delta}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{s.estimatedConflicts}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums">{s.avgDelaySec}s</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
