import { useEffect, useMemo, useState } from 'react';
import { CloudRain, Compass, Plus, Search, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import { apiFetch } from '../lib/api.ts';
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
  SkeletonRows,
} from '../components/ui/Primitives.tsx';
import type { RoadSegment } from '../types.ts';

const WEIGHT_DEFS = [
  { key: 'historicalIncidentWeight', label: 'Historical Incidents', color: '#FF5268' },
  { key: 'nearMissWeight', label: 'Near-Miss Frequency', color: '#FFB84D' },
  { key: 'trafficDensityWeight', label: 'Traffic Density', color: '#39A9FF' },
  { key: 'weatherVisibilityWeight', label: 'Weather & Visibility', color: '#26D9C8' },
  { key: 'roadCharacteristicsWeight', label: 'Road Characteristics', color: '#8B7CFF' },
  { key: 'pedestrianExposureWeight', label: 'Pedestrian Exposure', color: '#38D99B' },
] as const;

export function RoadRiskView() {
  const {
    roadSegments,
    riskConfig,
    canEdit,
    isAuthority,
    loadingData,
    saveRiskConfig,
    createRoadSegment,
    updateRoadSegment,
    deleteRoadSegment,
  } = useRoadguard();

  const [weights, setWeights] = useState({
    historicalIncidentWeight: riskConfig.historicalIncidentWeight,
    nearMissWeight: riskConfig.nearMissWeight,
    trafficDensityWeight: riskConfig.trafficDensityWeight,
    weatherVisibilityWeight: riskConfig.weatherVisibilityWeight,
    roadCharacteristicsWeight: riskConfig.roadCharacteristicsWeight,
    pedestrianExposureWeight: riskConfig.pedestrianExposureWeight,
  });

  useEffect(() => {
    setWeights({
      historicalIncidentWeight: riskConfig.historicalIncidentWeight,
      nearMissWeight: riskConfig.nearMissWeight,
      trafficDensityWeight: riskConfig.trafficDensityWeight,
      weatherVisibilityWeight: riskConfig.weatherVisibilityWeight,
      roadCharacteristicsWeight: riskConfig.roadCharacteristicsWeight,
      pedestrianExposureWeight: riskConfig.pedestrianExposureWeight,
    });
  }, [riskConfig]);

  const [savingWeights, setSavingWeights] = useState(false);
  const [enrichingId, setEnrichingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 'critical' | 'high' | 'moderate' | 'low'>('all');

  const [name, setName] = useState('');
  const [corridor, setCorridor] = useState('');
  const [region, setRegion] = useState('Coimbatore Central');
  const [roadClass, setRoadClass] = useState<RoadSegment['roadClass']>('arterial');
  const [lat, setLat] = useState(11.0168);
  const [lng, setLng] = useState(76.9558);

  const weightTotal = WEIGHT_DEFS.reduce((acc, d) => acc + weights[d.key], 0);

  const handleSaveWeights = async () => {
    setSavingWeights(true);
    setError(null);
    setMessage(null);
    try {
      await saveRiskConfig(weights);
      setMessage('Risk scoring factor weights saved to Firestore.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save weights.');
    } finally {
      setSavingWeights(false);
    }
  };

  const handleEnrichWeather = async (seg: RoadSegment) => {
    setEnrichingId(seg.id);
    setError(null);
    setMessage(null);
    try {
      const weather = await apiFetch<{
        condition: string;
        visibilityKm: number | null;
        temperatureC: number | null;
        weatherSeverityScore: number;
      }>(`/api/weather?lat=${seg.lat}&lng=${seg.lng}`);

      const scored = await apiFetch<{
        overallScore: number;
        riskLevel: RoadSegment['riskLevel'];
        confidence: number;
      }>('/api/math/risk-score', {
        method: 'POST',
        body: JSON.stringify({
          factors: {
            historicalIncidentScore: seg.historicalIncidentScore ?? null,
            nearMissFrequency: seg.nearMissFrequency ?? null,
            trafficVolume: seg.trafficVolume ?? null,
            weatherSeverity: weather.weatherSeverityScore,
            roadCharacteristicsRisk: seg.roadClass === 'urban_intersection' ? 72 : seg.roadClass === 'school_zone' ? 68 : 48,
            pedestrianExposure: seg.pedestrianExposure ?? null,
          },
          weights,
        }),
      });

      await updateRoadSegment(seg.id, {
        weatherCondition: `${weather.condition}${weather.temperatureC !== null ? ` (${weather.temperatureC}°C)` : ''}`,
        ...(weather.visibilityKm !== null ? { visibilityKm: weather.visibilityKm } : {}),
        riskScore: scored.overallScore,
        riskLevel: scored.riskLevel,
        confidence: scored.confidence,
        dataSource: 'weather_enriched',
      });
      setMessage(`Updated ${seg.name} with live Open-Meteo weather (${weather.condition}) and recalculated score: ${scored.overallScore}/100.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Weather enrichment failed.');
    } finally {
      setEnrichingId(null);
    }
  };

  const handleCreateSegment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      setError('Latitude must be between -90 and 90, and longitude between -180 and 180.');
      return;
    }
    try {
      await createRoadSegment({
        name: name.trim(),
        corridor: corridor.trim() || 'Primary Arterial',
        region: region.trim() || 'Coimbatore Central',
        roadClass,
        lat,
        lng,
        endLat: Math.min(90, lat + 0.004),
        endLng: Math.min(180, lng + 0.006),
        lanes: 4,
        speedLimitKmh: 50,
        trafficVolume: 1100,
        roadSurface: 'unknown',
        riskScore: 42,
        riskLevel: 'moderate',
        confidence: 55,
        dataSource: 'field_entry',
      });
      setName('');
      setCorridor('');
      setShowAdd(false);
      setMessage('New road segment persisted.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create road segment.');
    }
  };

  const handleDeleteSegment = async (id: string) => {
    setError(null);
    try {
      await deleteRoadSegment(id);
      setMessage('Road segment removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete road segment.');
    }
  };

  const sorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...roadSegments]
      .filter((s) => {
        const matchTier = tierFilter === 'all' || s.riskLevel === tierFilter;
        const matchQ = !q || s.name.toLowerCase().includes(q) || s.region.toLowerCase().includes(q) || s.corridor.toLowerCase().includes(q);
        return matchTier && matchQ;
      })
      .sort((a, b) => b.riskScore - a.riskScore);
  }, [roadSegments, search, tierFilter]);

  const avgRisk = roadSegments.length
    ? (roadSegments.reduce((s, r) => s + r.riskScore, 0) / roadSegments.length).toFixed(1)
    : '0.0';
  const highCrit = roadSegments.filter((s) => s.riskLevel === 'high' || s.riskLevel === 'critical').length;
  const missingWeather = roadSegments.filter((s) => !s.weatherCondition).length;

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Dynamic Road Risk Engine"
        subtitle="Explainable weighted risk scoring (0–100) with live Open-Meteo weather enrichment and missing-data renormalization so unknown factors never masquerade as zero risk."
        action={
          canEdit ? (
            <PrimaryButton onClick={() => setShowAdd((v) => !v)}>
              <Plus className="w-3.5 h-3.5" />
              Add Road Segment
            </PrimaryButton>
          ) : undefined
        }
      />

      {message && <AlertBanner tone="success" message={message} onDismiss={() => setMessage(null)} />}
      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Total Corridors" value={roadSegments.length} tone="primary" loading={loadingData} icon={<Compass className="w-4 h-4" />} />
        <MetricCard label="Critical / High" value={highCrit} tone={highCrit > 0 ? 'danger' : 'success'} loading={loadingData} />
        <MetricCard label="Mean Risk Score" value={`${avgRisk}/100`} tone="warning" loading={loadingData} />
        <MetricCard label="Missing Weather" value={missingWeather} tone={missingWeather > 0 ? 'warning' : 'cyan'} meta="Click Sync Weather per row" loading={loadingData} />
      </div>

      {showAdd && (
        <Panel className="rg-scale-in">
          <PanelHeader title="Register Road Segment" />
          <form onSubmit={(e) => void handleCreateSegment(e)} className="p-5 grid sm:grid-cols-3 gap-4 text-xs">
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Segment Name</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Peelamedu Signal Junction" className={FIELD_CLASS} />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Corridor</span>
              <input value={corridor} onChange={(e) => setCorridor(e.target.value)} placeholder="Avinashi Rd" className={FIELD_CLASS} />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Road Class</span>
              <select value={roadClass} onChange={(e) => setRoadClass(e.target.value as RoadSegment['roadClass'])} className={FIELD_CLASS}>
                <option value="expressway">Expressway</option>
                <option value="arterial">Arterial</option>
                <option value="collector">Collector</option>
                <option value="urban_intersection">Urban Intersection</option>
                <option value="school_zone">School Zone</option>
                <option value="pedestrian_corridor">Pedestrian Corridor</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Region</span>
              <input value={region} onChange={(e) => setRegion(e.target.value)} className={FIELD_CLASS} />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Latitude</span>
              <input type="number" step="0.0001" value={lat} onChange={(e) => setLat(Number(e.target.value))} className={`${FIELD_CLASS} font-mono`} />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Longitude</span>
              <input type="number" step="0.0001" value={lng} onChange={(e) => setLng(Number(e.target.value))} className={`${FIELD_CLASS} font-mono`} />
            </label>
            <div className="sm:col-span-3 flex justify-end gap-2">
              <SecondaryButton type="button" onClick={() => setShowAdd(false)}>Cancel</SecondaryButton>
              <PrimaryButton type="submit">Create Segment</PrimaryButton>
            </div>
          </form>
        </Panel>
      )}

      {/* Configurable Weights with Proportional Allocation Bar */}
      <Panel>
        <PanelHeader
          title="Factor Weight Configuration"
          subtitle={`Current raw total: ${weightTotal}% · Normalized automatically during calculation`}
          icon={<SlidersHorizontal className="w-4 h-4" />}
          action={
            isAuthority ? (
              <PrimaryButton onClick={() => void handleSaveWeights()} disabled={savingWeights}>
                {savingWeights ? 'Saving...' : 'Save Weights'}
              </PrimaryButton>
            ) : (
              <span className="text-[11px] text-slate-400">Authority role required to edit</span>
            )
          }
        />
        <div className="p-5 space-y-5">
          {/* Proportional visual weight bar */}
          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-[#101827]" role="img" aria-label="Relative risk factor weight allocation">
            {WEIGHT_DEFS.map((d) => {
              const pct = weightTotal > 0 ? (weights[d.key] / weightTotal) * 100 : 0;
              return (
                <div
                  key={d.key}
                  style={{ width: `${pct}%`, backgroundColor: d.color }}
                  title={`${d.label}: ${pct.toFixed(1)}%`}
                  className="transition-[width] duration-150"
                />
              );
            })}
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-xs">
            {WEIGHT_DEFS.map(({ key, label, color }) => {
              const normPct = weightTotal > 0 ? ((weights[key] / weightTotal) * 100).toFixed(0) : '0';
              return (
                <label key={key} className="space-y-1.5">
                  <div className="flex justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 font-medium">
                      <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: color }} aria-hidden="true" />
                      {label}
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      <strong className="text-slate-900 dark:text-slate-100">{weights[key]}</strong> ({normPct}%)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    value={weights[key]}
                    disabled={!isAuthority}
                    onChange={(e) => setWeights((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                    className="w-full accent-[#39A9FF]"
                  />
                </label>
              );
            })}
          </div>
        </div>
      </Panel>

      {/* High-Risk Corridor Ranking Table */}
      <Panel className="overflow-hidden">
        <PanelHeader
          title="Corridor Risk Ranking"
          subtitle={`${sorted.length} segment(s) shown`}
          action={
            <FilterBar
              ariaLabel="Filter corridors by risk tier"
              value={tierFilter}
              onChange={setTierFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'critical', label: 'Critical' },
                { value: 'high', label: 'High' },
                { value: 'moderate', label: 'Moderate' },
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
              placeholder="Search corridor, segment, or region..."
              className={`${FIELD_CLASS} pl-9`}
            />
          </div>
        </div>

        {loadingData ? (
          <SkeletonRows rows={5} />
        ) : sorted.length === 0 ? (
          <div className="p-6">
            <EmptyNotice
              icon={<Compass className="w-5 h-5" />}
              title="No road segments match"
              description="Add a corridor segment above, adjust filters, or load the labeled synthetic dataset from the Command Centre."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#101827] text-slate-500">
                <tr>
                  <th className="text-left font-medium px-5 py-3">Corridor / Segment</th>
                  <th className="text-left font-medium px-4 py-3">Class</th>
                  <th className="text-right font-medium px-4 py-3">Risk Score</th>
                  <th className="text-left font-medium px-4 py-3">Tier</th>
                  <th className="text-left font-medium px-4 py-3">Weather</th>
                  <th className="text-right font-medium px-4 py-3">Conf.</th>
                  <th className="text-left font-medium px-4 py-3">Source</th>
                  <th className="text-right font-medium px-5 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E2D44]">
                {sorted.map((seg) => {
                  const barColor =
                    seg.riskLevel === 'critical'
                      ? '#FF5268'
                      : seg.riskLevel === 'high'
                        ? '#FFB84D'
                        : seg.riskLevel === 'moderate'
                          ? '#39A9FF'
                          : '#38D99B';
                  return (
                    <tr key={seg.id} className="hover:bg-slate-50 dark:hover:bg-[#182538]/50 transition-colors">
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{seg.name}</p>
                        <p className="text-[11px] text-slate-500">{seg.region}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-500 capitalize whitespace-nowrap">{seg.roadClass.replace(/_/g, ' ')}</td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2.5 justify-end">
                          <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-[#101827] overflow-hidden hidden sm:block">
                            <div className="h-full rounded-full" style={{ width: `${Math.min(100, seg.riskScore)}%`, backgroundColor: barColor }} />
                          </div>
                          <span className="font-mono font-semibold tabular-nums w-8 text-right">{seg.riskScore}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3"><RiskLabel level={seg.riskLevel} /></td>
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{seg.weatherCondition || 'Missing data'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">{seg.confidence}%</td>
                      <td className="px-4 py-3 text-slate-500 capitalize whitespace-nowrap">{seg.dataSource.replace(/_/g, ' ')}</td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          {canEdit && (
                            <button
                              type="button"
                              disabled={enrichingId === seg.id}
                              onClick={() => void handleEnrichWeather(seg)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-[#39A9FF]/40 text-[#0284c7] dark:text-[#39A9FF] hover:bg-[#39A9FF]/10 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                              title="Fetch live Open-Meteo weather & recalculate risk"
                            >
                              <CloudRain className={`w-3 h-3 ${enrichingId === seg.id ? 'animate-pulse' : ''}`} />
                              {enrichingId === seg.id ? 'Syncing...' : 'Sync Weather'}
                            </button>
                          )}
                          {isAuthority && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteSegment(seg.id)}
                              className="p-1.5 rounded text-slate-400 hover:text-[#FF5268] hover:bg-[#FF5268]/10 transition-colors cursor-pointer"
                              title="Delete segment"
                              aria-label={`Delete ${seg.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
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
