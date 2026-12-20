import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, Check, Plus, Search } from 'lucide-react';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import {
  AlertBanner,
  EmptyNotice,
  FIELD_CLASS,
  FilterBar,
  getChartTheme,
  MetricCard,
  Panel,
  PanelHeader,
  PrimaryButton,
  RiskLabel,
  SecondaryButton,
  SectionTitle,
} from '../components/ui/Primitives.tsx';
import { formatTimestamp, type BehaviourEvent } from '../types.ts';

export function BehaviourView() {
  const { behaviourEvents, roadSegments, canEdit, theme, loadingData, createBehaviourEvent, toggleBehaviourReviewed } = useRoadguard();
  const [sevFilter, setSevFilter] = useState<'all' | 'critical' | 'high' | 'medium' | 'low'>('all');
  const [reviewFilter, setReviewFilter] = useState<'all' | 'pending' | 'reviewed'>('all');
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [category, setCategory] = useState<BehaviourEvent['category']>('aggressive_lane_change');
  const [objectId, setObjectId] = useState('VEH-501');
  const [locationLabel, setLocationLabel] = useState('');
  const [severity, setSeverity] = useState<BehaviourEvent['severity']>('medium');
  const [evidence, setEvidence] = useState('');

  const chart = getChartTheme(theme);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return behaviourEvents.filter((e) => {
      const matchSev = sevFilter === 'all' || e.severity === sevFilter;
      const matchRev = reviewFilter === 'all' || (reviewFilter === 'reviewed' ? e.reviewed : !e.reviewed);
      const matchQ =
        !q ||
        e.objectId.toLowerCase().includes(q) ||
        e.locationLabel.toLowerCase().includes(q) ||
        e.evidence.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q);
      return matchSev && matchRev && matchQ;
    });
  }, [behaviourEvents, sevFilter, reviewFilter, search]);

  const chartData = useMemo(() => {
    const map: Record<string, number> = {};
    behaviourEvents.forEach((b) => {
      const k = b.category.replace(/_/g, ' ');
      map[k] = (map[k] || 0) + 1;
    });
    return Object.entries(map).map(([name, count]) => ({ name, count }));
  }, [behaviourEvents]);

  const pendingCount = behaviourEvents.filter((b) => !b.reviewed).length;
  const highCritCount = behaviourEvents.filter((b) => b.severity === 'high' || b.severity === 'critical').length;
  const reviewedCount = behaviourEvents.filter((b) => b.reviewed).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evidence.trim()) return;
    setError(null);
    try {
      await createBehaviourEvent({
        segmentId: roadSegments[0]?.id,
        locationLabel: locationLabel.trim() || roadSegments[0]?.name || 'Unassigned Corridor',
        objectId: objectId.trim() || 'VEH-000',
        category,
        severity,
        evidence: evidence.trim(),
        confidence: 80,
        riskContribution: severity === 'critical' ? 28 : severity === 'high' ? 20 : severity === 'medium' ? 12 : 6,
        reviewed: false,
        sourceType: 'image_analysis',
      });
      setEvidence('');
      setLocationLabel('');
      setShowAdd(false);
      setFeedback('Behaviour indicator logged for human analyst review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log behaviour indicator.');
    }
  };

  const handleToggleReviewed = async (id: string, nextReviewed: boolean) => {
    setError(null);
    try {
      await toggleBehaviourReviewed(id, nextReviewed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update review status.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Behaviour Intelligence"
        subtitle="Non-identifying driving pattern indicators flagged for human analyst review. Personal driver identity and intent are never inferred."
        action={
          canEdit ? (
            <PrimaryButton onClick={() => setShowAdd((v) => !v)}>
              <Plus className="w-3.5 h-3.5" />
              Log Behaviour Indicator
            </PrimaryButton>
          ) : undefined
        }
      />

      {feedback && <AlertBanner tone="success" message={feedback} onDismiss={() => setFeedback(null)} />}
      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Total Indicators" value={behaviourEvents.length} tone="primary" loading={loadingData} icon={<Activity className="w-4 h-4" />} />
        <MetricCard label="Awaiting Review" value={pendingCount} tone={pendingCount > 0 ? 'warning' : 'success'} loading={loadingData} />
        <MetricCard label="High / Critical" value={highCritCount} tone={highCritCount > 0 ? 'danger' : 'neutral'} loading={loadingData} />
        <MetricCard label="Analyst Reviewed" value={reviewedCount} tone="cyan" loading={loadingData} />
      </div>

      {showAdd && (
        <Panel className="rg-scale-in">
          <PanelHeader title="Log Observable Behaviour Indicator" subtitle="Record objective kinematic evidence only" />
          <form onSubmit={(e) => void handleSubmit(e)} className="p-5 grid sm:grid-cols-4 gap-4 text-xs">
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Category</span>
              <select value={category} onChange={(e) => setCategory(e.target.value as BehaviourEvent['category'])} className={FIELD_CLASS}>
                <option value="aggressive_lane_change">Aggressive lane change</option>
                <option value="unsafe_overtaking">Unsafe overtaking</option>
                <option value="tailgating">Tailgating</option>
                <option value="abrupt_braking">Abrupt braking</option>
                <option value="speed_variance">Speed variance</option>
                <option value="wrong_way_indicator">Wrong-way indicator</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Tracked Object ID</span>
              <input value={objectId} onChange={(e) => setObjectId(e.target.value)} className={`${FIELD_CLASS} font-mono`} />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Location</span>
              <input value={locationLabel} onChange={(e) => setLocationLabel(e.target.value)} placeholder={roadSegments[0]?.name || 'Intersection label'} className={FIELD_CLASS} />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Severity</span>
              <select value={severity} onChange={(e) => setSeverity(e.target.value as BehaviourEvent['severity'])} className={FIELD_CLASS}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </label>
            <label className="sm:col-span-4 space-y-1.5">
              <span className="text-slate-500 font-medium">Observed Evidence</span>
              <textarea
                required
                rows={2}
                value={evidence}
                onChange={(e) => setEvidence(e.target.value)}
                placeholder="Describe observable kinematic evidence only (no driver accusations)."
                className={FIELD_CLASS}
              />
            </label>
            <div className="sm:col-span-4 flex justify-end gap-2">
              <SecondaryButton type="button" onClick={() => setShowAdd(false)}>Cancel</SecondaryButton>
              <PrimaryButton type="submit">Save Indicator</PrimaryButton>
            </div>
          </form>
        </Panel>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <Panel className="lg:col-span-5 flex flex-col">
          <PanelHeader title="Frequency by Category" subtitle="Persisted behaviour classifications" />
          <div className="p-5 flex-1 flex items-center">
            {chartData.length === 0 ? (
              <p className="w-full text-xs text-slate-500 text-center py-16">No records yet.</p>
            ) : (
              <div className="w-full h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} layout="vertical" margin={{ left: 6, right: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} horizontal={false} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: chart.axis }} />
                    <YAxis type="category" dataKey="name" width={125} tick={{ fontSize: 11, fill: chart.axis }} />
                    <Tooltip contentStyle={chart.tooltipStyle} cursor={{ fill: chart.cursorFill }} />
                    <Bar dataKey="count" fill="#26D9C8" radius={[0, 4, 4, 0]} maxBarSize={26} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Panel>

        <Panel className="lg:col-span-7 flex flex-col">
          <PanelHeader
            title="Analyst Review Queue"
            subtitle={`${filtered.length} matching indicator(s)`}
            action={
              <FilterBar
                ariaLabel="Filter by review status"
                value={reviewFilter}
                onChange={setReviewFilter}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'pending', label: 'Pending', count: pendingCount },
                  { value: 'reviewed', label: 'Reviewed', count: reviewedCount },
                ]}
              />
            }
          />
          <div className="p-4 border-b border-slate-100 dark:border-[#1E2D44] flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search object ID, location, or evidence..."
                className={`${FIELD_CLASS} pl-9`}
              />
            </div>
            <FilterBar
              ariaLabel="Filter by severity"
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
          </div>

          <div className="flex-1">
            {filtered.length === 0 ? (
              <div className="p-6">
                <EmptyNotice
                  icon={<Activity className="w-5 h-5" />}
                  title="No behaviour events match"
                  description="Load the sample dataset from the Command Centre, adjust filters, or log a new indicator."
                />
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1E2D44] max-h-[420px] overflow-y-auto">
                {filtered.map((ev) => (
                  <div key={ev.id} className="px-5 py-3.5 flex flex-wrap items-start justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-[#182538]/40 transition-colors">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#0284c7] dark:text-[#39A9FF]">{ev.objectId}</span>
                        <span className="text-slate-400" aria-hidden="true">·</span>
                        <span className="font-medium capitalize text-slate-900 dark:text-slate-100">{ev.category.replace(/_/g, ' ')}</span>
                        <span className="text-slate-400" aria-hidden="true">·</span>
                        <RiskLabel level={ev.severity} />
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{ev.evidence}</p>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {ev.locationLabel} · Conf. {ev.confidence}% · Risk +{ev.riskContribution} · {formatTimestamp(ev.createdAt)}
                      </p>
                    </div>
                    {canEdit && (
                      <SecondaryButton
                        onClick={() => void handleToggleReviewed(ev.id, !ev.reviewed)}
                        className={ev.reviewed ? 'border-[#38D99B]/45 text-[#059669] dark:text-[#38D99B]' : ''}
                      >
                        <Check className="w-3.5 h-3.5" />
                        {ev.reviewed ? 'Reviewed' : 'Mark Reviewed'}
                      </SecondaryButton>
                    )}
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
