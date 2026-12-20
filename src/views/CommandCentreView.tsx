import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Compass,
  Database,
  Download,
  Footprints,
  RefreshCw,
  Siren,
  Video,
} from 'lucide-react';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import { RiskMap } from '../components/RiskMap.tsx';
import {
  AlertBanner,
  EmptyNotice,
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
import { formatTimestamp, type NavSection } from '../types.ts';

export function CommandCentreView({ onNavigate }: { onNavigate: (s: NavSection) => void }) {
  const {
    roadSegments,
    cameras,
    incidents,
    nearMissEvents,
    behaviourEvents,
    pedestrianConflicts,
    region,
    theme,
    canEdit,
    loadingData,
    seedSampleDataset,
    refreshAll,
  } = useRoadguard();

  const [riskFilter, setRiskFilter] = useState<'all' | 'critical' | 'high' | 'moderate' | 'low'>('all');
  const [seeding, setSeeding] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'error' | 'success'; text: string } | null>(null);

  const chart = getChartTheme(theme);

  const filteredSegments = useMemo(
    () =>
      roadSegments.filter(
        (s) =>
          (region === 'All Regions' || s.region === region) &&
          (riskFilter === 'all' || s.riskLevel === riskFilter)
      ),
    [roadSegments, region, riskFilter]
  );

  const highRiskCount = roadSegments.filter((s) => s.riskLevel === 'high' || s.riskLevel === 'critical').length;
  const activeIncidents = incidents.filter((i) => i.status !== 'resolved' && i.status !== 'closed').length;
  const pendingResponses = incidents.filter(
    (i) => i.status === 'verified' || i.status === 'response_recommended' || i.status === 'response_initiated'
  ).length;
  const activeCamCount = cameras.filter((c) => c.status === 'active').length;
  const totalPedestriansObserved = pedestrianConflicts.reduce((acc, p) => acc + p.pedestrianCount, 0);
  const syntheticCount = roadSegments.filter((s) => s.dataSource === 'sample_dataset').length;

  const riskDist = useMemo(() => {
    const counts = { critical: 0, high: 0, moderate: 0, low: 0 };
    roadSegments.forEach((s) => {
      counts[s.riskLevel] = (counts[s.riskLevel] || 0) + 1;
    });
    return [
      { name: 'Critical', value: counts.critical, color: '#FF5268' },
      { name: 'High', value: counts.high, color: '#FFB84D' },
      { name: 'Moderate', value: counts.moderate, color: '#39A9FF' },
      { name: 'Low', value: counts.low, color: '#38D99B' },
    ];
  }, [roadSegments]);

  const behaviourChart = useMemo(() => {
    const map: Record<string, number> = {};
    behaviourEvents.forEach((b) => {
      const key = b.category.replace(/_/g, ' ');
      map[key] = (map[key] || 0) + 1;
    });
    return Object.entries(map).map(([name, count]) => ({ name, count }));
  }, [behaviourEvents]);

  const feed = useMemo(() => {
    const items: Array<{
      id: string;
      type: string;
      title: string;
      location: string;
      severity: string;
      confidence: number;
      ts: string;
      target: NavSection;
    }> = [];
    nearMissEvents.forEach((n) =>
      items.push({
        id: n.id,
        type: 'Near-miss',
        title: `${n.participantsSummary} (TTC ${n.ttcSeconds}s)`,
        location: n.locationLabel,
        severity: n.severity,
        confidence: n.confidence,
        ts: formatTimestamp(n.createdAt),
        target: 'collision',
      })
    );
    incidents.forEach((i) =>
      items.push({
        id: i.id,
        type: 'Incident',
        title: i.title,
        location: i.locationLabel,
        severity: i.severity,
        confidence: i.confidence,
        ts: formatTimestamp(i.createdAt),
        target: 'incidents',
      })
    );
    behaviourEvents.forEach((b) =>
      items.push({
        id: b.id,
        type: 'Behaviour',
        title: `${b.category.replace(/_/g, ' ')} (${b.objectId})`,
        location: b.locationLabel,
        severity: b.severity,
        confidence: b.confidence,
        ts: formatTimestamp(b.createdAt),
        target: 'behaviour',
      })
    );
    pedestrianConflicts.forEach((p) =>
      items.push({
        id: p.id,
        type: 'Pedestrian',
        title: `${p.conflictType.replace(/_/g, ' ')} (${p.pedestrianCount} pedestrians)`,
        location: p.crossingLabel,
        severity: p.severity,
        confidence: p.confidence,
        ts: formatTimestamp(p.createdAt),
        target: 'pedestrians',
      })
    );
    return items.slice(0, 12);
  }, [nearMissEvents, incidents, behaviourEvents, pedestrianConflicts]);

  const handleSeed = async () => {
    setSeeding(true);
    setFeedback(null);
    try {
      await seedSampleDataset();
      setFeedback({ tone: 'success', text: 'Synthetic test dataset loaded into Firestore and clearly labeled.' });
    } catch (err) {
      setFeedback({ tone: 'error', text: err instanceof Error ? err.message : 'Unable to load sample data.' });
    } finally {
      setSeeding(false);
    }
  };

  const handleExportSummary = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      syntheticRecordsPresent: syntheticCount > 0,
      roadSegments: filteredSegments,
      incidents,
      nearMissEvents,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'roadguard-command-snapshot.json';
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({ tone: 'info', text: 'Command snapshot exported to roadguard-command-snapshot.json.' });
  };

  const isEmpty = roadSegments.length === 0 && incidents.length === 0 && nearMissEvents.length === 0;

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Command Centre"
        subtitle={
          syntheticCount > 0
            ? `Unified predictive road safety overview · ${syntheticCount} corridor(s) explicitly marked as synthetic sample data · Region: ${region}`
            : `Unified predictive road safety overview sourced from persistent workspace records · Region: ${region}`
        }
        action={
          <>
            <SecondaryButton onClick={() => void refreshAll()} disabled={loadingData}>
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              Refresh
            </SecondaryButton>
            <SecondaryButton onClick={handleExportSummary} disabled={isEmpty}>
              <Download className="w-3.5 h-3.5" />
              Export JSON
            </SecondaryButton>
            {canEdit && isEmpty && (
              <PrimaryButton onClick={() => void handleSeed()} disabled={seeding}>
                <Database className="w-3.5 h-3.5" />
                {seeding ? 'Loading...' : 'Load Sample Dataset'}
              </PrimaryButton>
            )}
          </>
        }
      />

      {feedback && (
        <AlertBanner tone={feedback.tone} message={feedback.text} onDismiss={() => setFeedback(null)} />
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Monitored Corridors"
          value={roadSegments.length}
          meta={syntheticCount > 0 ? 'Includes labeled sample data' : 'From persistent database'}
          tone="primary"
          loading={loadingData}
          icon={<Compass className="w-4 h-4" />}
          onClick={() => onNavigate('road-risk')}
        />
        <MetricCard
          label="High-Risk Corridors"
          value={highRiskCount}
          meta="Dynamic score 58 or higher"
          tone={highRiskCount > 0 ? 'warning' : 'success'}
          loading={loadingData}
          icon={<AlertTriangle className="w-4 h-4" />}
          onClick={() => onNavigate('road-risk')}
        />
        <MetricCard
          label="Active Incidents"
          value={activeIncidents}
          meta="Open review lifecycle"
          tone={activeIncidents > 0 ? 'danger' : 'success'}
          loading={loadingData}
          icon={<Siren className="w-4 h-4" />}
          onClick={() => onNavigate('incidents')}
        />
        <MetricCard
          label="Pending Responses"
          value={pendingResponses}
          meta="Human authorization required"
          tone={pendingResponses > 0 ? 'danger' : 'neutral'}
          loading={loadingData}
          onClick={() => onNavigate('emergency')}
        />
        <MetricCard
          label="Near-Miss Events"
          value={nearMissEvents.length}
          meta="Trajectory conflict records"
          tone="warning"
          loading={loadingData}
          onClick={() => onNavigate('collision')}
        />
        <MetricCard
          label="Active Camera Streams"
          value={`${activeCamCount} / ${cameras.length}`}
          meta={cameras.length === 0 ? 'No cameras registered' : 'Live vs sample / unconfigured'}
          tone={activeCamCount > 0 ? 'cyan' : 'neutral'}
          loading={loadingData}
          icon={<Video className="w-4 h-4" />}
          onClick={() => onNavigate('live-traffic')}
        />
        <MetricCard
          label="Pedestrians in Conflicts"
          value={totalPedestriansObserved}
          meta={`${pedestrianConflicts.length} crossing record(s)`}
          tone="primary"
          loading={loadingData}
          icon={<Footprints className="w-4 h-4" />}
          onClick={() => onNavigate('pedestrians')}
        />
        <MetricCard
          label="Behaviour Indicators"
          value={behaviourEvents.length}
          meta={`${behaviourEvents.filter((b) => !b.reviewed).length} awaiting analyst review`}
          tone="neutral"
          loading={loadingData}
          icon={<Activity className="w-4 h-4" />}
          onClick={() => onNavigate('behaviour')}
        />
      </div>

      {isEmpty && !loadingData ? (
        <EmptyNotice
          icon={<Database className="w-5 h-5" />}
          title="No road safety records stored yet"
          description={
            canEdit
              ? 'Load the explicitly labeled synthetic test dataset to explore all maps, analytics, and multi-agent workflows immediately, or import your own CSV / video files in Data Management.'
              : 'Your account currently has Viewer access. Ask an administrator to assign an Editor role or load initial corridor records.'
          }
          action={
            canEdit ? (
              <>
                <PrimaryButton onClick={() => void handleSeed()} disabled={seeding}>
                  <Database className="w-3.5 h-3.5" />
                  {seeding ? 'Loading Dataset...' : 'Load Labeled Sample Dataset'}
                </PrimaryButton>
                <SecondaryButton onClick={() => onNavigate('data-management')}>
                  Open Data Management
                </SecondaryButton>
              </>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Geospatial Map & Filter */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Operational Risk Map
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Corridors color-coded by calculated risk score · Click any segment or incident marker to inspect
                </p>
              </div>
              <FilterBar
                ariaLabel="Filter map by risk level"
                value={riskFilter}
                onChange={setRiskFilter}
                options={[
                  { value: 'all', label: 'All Risk', count: roadSegments.length },
                  { value: 'critical', label: 'Critical', count: riskDist[0].value },
                  { value: 'high', label: 'High', count: riskDist[1].value },
                  { value: 'moderate', label: 'Moderate', count: riskDist[2].value },
                  { value: 'low', label: 'Low', count: riskDist[3].value },
                ]}
              />
            </div>

            <RiskMap
              segments={filteredSegments}
              incidents={incidents}
              cameras={cameras}
              darkMode={theme === 'dark'}
              heightClass="h-[430px]"
              onSelectSegment={() => onNavigate('road-risk')}
              onSelectIncident={() => onNavigate('incidents')}
            />
          </div>

          {/* Analytics + Chronological Intelligence Feed */}
          <div className="grid lg:grid-cols-12 gap-6 items-stretch">
            <Panel className="lg:col-span-4 flex flex-col">
              <PanelHeader title="Risk Distribution" subtitle="Monitored corridors by calculated tier" />
              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={riskDist}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={80}
                        paddingAngle={3}
                        stroke="none"
                      >
                        {riskDist.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={chart.tooltipStyle} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-2 gap-x-5 gap-y-2 text-xs pt-2 border-t border-slate-100 dark:border-[#1E2D44]">
                  {riskDist.map((d) => (
                    <div key={d.name} className="flex items-center justify-between py-1">
                      <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300">
                        <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: d.color }} aria-hidden="true" />
                        {d.name}
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {d.value}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </Panel>

            <Panel className="lg:col-span-4 flex flex-col">
              <PanelHeader title="Behaviour Classifications" subtitle="Flagged manoeuvre indicators by category" />
              <div className="p-5 flex-1 flex items-center">
                {behaviourChart.length === 0 ? (
                  <p className="w-full text-xs text-slate-500 text-center py-14">No behaviour events recorded.</p>
                ) : (
                  <div className="w-full h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={behaviourChart} layout="vertical" margin={{ left: 6, right: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} horizontal={false} />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: chart.axis }} />
                        <YAxis type="category" dataKey="name" width={118} tick={{ fontSize: 11, fill: chart.axis }} />
                        <Tooltip contentStyle={chart.tooltipStyle} cursor={{ fill: chart.cursorFill }} />
                        <Bar dataKey="count" fill="#39A9FF" radius={[0, 4, 4, 0]} maxBarSize={26} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </Panel>

            <Panel className="lg:col-span-4 flex flex-col">
              <PanelHeader
                title="Intelligence Feed"
                subtitle="Recent persisted events"
                action={
                  <button
                    type="button"
                    onClick={() => onNavigate('incidents')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0284c7] dark:text-[#39A9FF] hover:underline cursor-pointer"
                  >
                    View all
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </button>
                }
              />
              <div className="divide-y divide-slate-100 dark:divide-[#1E2D44] overflow-y-auto max-h-72 flex-1">
                {feed.length === 0 ? (
                  <p className="p-6 text-xs text-slate-500 text-center">No recent events to display.</p>
                ) : (
                  feed.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => onNavigate(ev.target)}
                      className="w-full text-left px-5 py-3 hover:bg-slate-50 dark:hover:bg-[#182538]/60 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {ev.type} · {ev.ts}
                        </span>
                        <RiskLabel level={ev.severity} />
                      </div>
                      <p className="mt-1 text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {ev.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono tabular-nums">
                        {ev.location} · Conf. {ev.confidence}%
                      </p>
                    </button>
                  ))
                )}
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
