import { useMemo, useState } from 'react';
import { Footprints, Plus, Search } from 'lucide-react';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import {
  AlertBanner,
  EmptyNotice,
  FIELD_CLASS,
  FilterBar,
  MetricCard,
  Panel,
  PanelHeader,
  PrimaryButton,
  RiskLabel,
  SecondaryButton,
  SectionTitle,
} from '../components/ui/Primitives.tsx';
import { formatTimestamp, SAMPLE_IMAGES, type PedestrianConflict } from '../types.ts';

const INTERVENTIONS = [
  { title: 'Leading Pedestrian Interval (LPI)', detail: '3–7 second head start before conflicting vehicle turns.' },
  { title: 'Raised Speed Tables', detail: 'Physical calming reducing turn approach speeds below 25 km/h.' },
  { title: 'Overhead Warm-LED Lighting', detail: 'Vertical illuminance on crosswalk aprons for dusk and night visibility.' },
  { title: 'Curb Extensions', detail: 'Shorten crossing exposure and improve sightlines past parked vehicles.' },
];

export function PedestrianSafetyView() {
  const { pedestrianConflicts, roadSegments, canEdit, loadingData, createPedestrianConflict } = useRoadguard();
  const [showAdd, setShowAdd] = useState(false);
  const [sevFilter, setSevFilter] = useState<'all' | 'critical' | 'high' | 'medium' | 'low'>('all');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const [crossingLabel, setCrossingLabel] = useState('');
  const [conflictType, setConflictType] = useState<PedestrianConflict['conflictType']>('unyielding_turn');
  const [severity, setSeverity] = useState<PedestrianConflict['severity']>('high');
  const [pedCount, setPedCount] = useState(4);
  const [minProx, setMinProx] = useState(2.2);
  const [intervention, setIntervention] = useState('Introduce 4s leading pedestrian interval and high-visibility curb extensions.');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pedestrianConflicts.filter((p) => {
      const matchSev = sevFilter === 'all' || p.severity === sevFilter;
      const matchQ = !q || p.crossingLabel.toLowerCase().includes(q) || p.recommendedIntervention.toLowerCase().includes(q);
      return matchSev && matchQ;
    });
  }, [pedestrianConflicts, sevFilter, search]);

  const totalPeds = pedestrianConflicts.reduce((s, p) => s + p.pedestrianCount, 0);
  const highCrit = pedestrianConflicts.filter((p) => p.severity === 'high' || p.severity === 'critical').length;
  const avgProx = pedestrianConflicts.length
    ? (pedestrianConflicts.reduce((s, p) => s + p.minProximityMeters, 0) / pedestrianConflicts.length).toFixed(1)
    : '—';

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!crossingLabel.trim()) return;
    setError(null);
    try {
      await createPedestrianConflict({
        segmentId: roadSegments[0]?.id,
        crossingLabel: crossingLabel.trim(),
        conflictType,
        severity,
        pedestrianCount: pedCount,
        minProximityMeters: minProx,
        calibrated: false,
        recommendedIntervention: intervention.trim(),
        confidence: 80,
        sourceType: 'image_analysis',
      });
      setCrossingLabel('');
      setShowAdd(false);
      setFeedback('Crossing conflict record saved to Firestore.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save crossing conflict record.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Pedestrian & Vulnerable Road User Safety"
        subtitle="Crossing conflict tracking, exposure analysis, and evidence-based infrastructure interventions. No identity, age, or medical attributes are ever inferred."
        action={
          canEdit ? (
            <PrimaryButton onClick={() => setShowAdd((v) => !v)}>
              <Plus className="w-3.5 h-3.5" />
              Log Crossing Conflict
            </PrimaryButton>
          ) : undefined
        }
      />

      {feedback && <AlertBanner tone="success" message={feedback} onDismiss={() => setFeedback(null)} />}
      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Crossing Records" value={pedestrianConflicts.length} tone="primary" loading={loadingData} icon={<Footprints className="w-4 h-4" />} />
        <MetricCard label="Pedestrians Observed" value={totalPeds} tone="cyan" loading={loadingData} />
        <MetricCard label="High / Critical" value={highCrit} tone={highCrit > 0 ? 'danger' : 'success'} loading={loadingData} />
        <MetricCard label="Avg Min Proximity" value={avgProx === '—' ? '—' : `${avgProx}m`} tone="warning" loading={loadingData} />
      </div>

      {showAdd && (
        <Panel className="rg-scale-in">
          <PanelHeader title="Log Crossing Conflict" subtitle="Evaluates crossing geometry only" />
          <form onSubmit={(e) => void handleAdd(e)} className="p-5 grid sm:grid-cols-4 gap-4 text-xs">
            <label className="sm:col-span-2 space-y-1.5">
              <span className="text-slate-500 font-medium">Crossing Location</span>
              <input required value={crossingLabel} onChange={(e) => setCrossingLabel(e.target.value)} placeholder="e.g. Town Hall North Zebra Crossing" className={FIELD_CLASS} />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Conflict Type</span>
              <select value={conflictType} onChange={(e) => setConflictType(e.target.value as PedestrianConflict['conflictType'])} className={FIELD_CLASS}>
                <option value="unyielding_turn">Unyielding turn</option>
                <option value="midblock_crossing">Midblock crossing</option>
                <option value="signal_phase_conflict">Signal phase conflict</option>
                <option value="poor_visibility_approach">Poor visibility approach</option>
                <option value="cyclist_door_zone">Cyclist door zone</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Severity</span>
              <select value={severity} onChange={(e) => setSeverity(e.target.value as PedestrianConflict['severity'])} className={FIELD_CLASS}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Pedestrian Count</span>
              <input type="number" min={1} max={300} value={pedCount} onChange={(e) => setPedCount(Number(e.target.value))} className={`${FIELD_CLASS} font-mono`} />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Min Proximity (m, est.)</span>
              <input type="number" step="0.1" min={0} value={minProx} onChange={(e) => setMinProx(Number(e.target.value))} className={`${FIELD_CLASS} font-mono`} />
            </label>
            <label className="sm:col-span-2 space-y-1.5">
              <span className="text-slate-500 font-medium">Recommended Intervention</span>
              <input required value={intervention} onChange={(e) => setIntervention(e.target.value)} className={FIELD_CLASS} />
            </label>
            <div className="sm:col-span-4 flex justify-end gap-2">
              <SecondaryButton type="button" onClick={() => setShowAdd(false)}>Cancel</SecondaryButton>
              <PrimaryButton type="submit">Save Conflict Record</PrimaryButton>
            </div>
          </form>
        </Panel>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <Panel className="lg:col-span-5 overflow-hidden flex flex-col">
          <div className="relative bg-[#080D18] aspect-video flex items-center justify-center">
            {!imgFailed ? (
              <img
                src={SAMPLE_IMAGES.crossing}
                alt="Sample wet crosswalk at dusk with pedestrians"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <Footprints className="w-8 h-8 text-slate-500" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#080D18]/90 via-[#080D18]/25 to-transparent" />
            <div className="absolute bottom-3 left-4 right-4">
              <p className="text-xs font-semibold text-white">Reference Crossing Geometry (Sample Scene)</p>
              <p className="text-[11px] text-slate-300">Low-light wet pavement increases stopping distances and glare risk.</p>
            </div>
          </div>
          <div className="p-5 flex-1">
            <h3 className="text-sm font-semibold mb-3">Evidence-Based Intervention Catalog</h3>
            <div className="divide-y divide-slate-100 dark:divide-[#1E2D44] text-xs">
              {INTERVENTIONS.map((item) => (
                <div key={item.title} className="py-2.5 space-y-0.5">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{item.title}</p>
                  <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </Panel>

        <Panel className="lg:col-span-7 flex flex-col">
          <PanelHeader
            title="Recorded Crossing Conflicts"
            subtitle={`${filtered.length} matching record(s)`}
            icon={<Footprints className="w-4 h-4 text-[#26D9C8]" />}
            action={
              <FilterBar
                ariaLabel="Filter pedestrian conflicts by severity"
                value={sevFilter}
                onChange={setSevFilter}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'critical', label: 'Critical' },
                  { value: 'high', label: 'High' },
                  { value: 'medium', label: 'Medium' },
                  { value: 'low', label: 'Low' },
                ]}
              />
            }
          />
          <div className="px-5 py-3 border-b border-slate-100 dark:border-[#1E2D44]">
            <div className="relative max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search crossing or intervention..."
                className={`${FIELD_CLASS} pl-9`}
              />
            </div>
          </div>
          <div className="flex-1">
            {filtered.length === 0 ? (
              <div className="p-6">
                <EmptyNotice
                  icon={<Footprints className="w-5 h-5" />}
                  title="No pedestrian conflicts match"
                  description="Log a crossing observation above, adjust filters, or load the sample dataset from the Command Centre."
                />
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1E2D44] max-h-[420px] overflow-y-auto">
                {filtered.map((p) => (
                  <div key={p.id} className="px-5 py-4 space-y-1.5 hover:bg-slate-50/70 dark:hover:bg-[#182538]/40 transition-colors">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">{p.crossingLabel}</span>
                      <RiskLabel level={p.severity} />
                    </div>
                    <p className="text-[11px] text-slate-500 font-mono tabular-nums capitalize">
                      {p.conflictType.replace(/_/g, ' ')} · {p.pedestrianCount} pedestrians · Min. prox. {p.minProximityMeters}m ({p.calibrated ? 'calibrated' : 'uncalibrated'}) · {formatTimestamp(p.createdAt)}
                    </p>
                    <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                      <strong className="font-semibold">Intervention:</strong> {p.recommendedIntervention}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
