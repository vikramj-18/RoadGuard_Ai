import { useMemo, useState } from 'react';
import { MapPin, Search } from 'lucide-react';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import { RiskMap } from '../components/RiskMap.tsx';
import {
  FIELD_CLASS,
  FilterBar,
  Panel,
  PanelHeader,
  RiskLabel,
  SectionTitle,
} from '../components/ui/Primitives.tsx';
import type { Incident, RoadSegment } from '../types.ts';

export function GeospatialMapView() {
  const { roadSegments, incidents, cameras, theme } = useRoadguard();
  const [riskFilter, setRiskFilter] = useState<'all' | 'critical' | 'high' | 'moderate' | 'low'>('all');
  const [showCameras, setShowCameras] = useState(true);
  const [showIncidents, setShowIncidents] = useState(true);
  const [selectedSeg, setSelectedSeg] = useState<RoadSegment | null>(null);
  const [selectedInc, setSelectedInc] = useState<Incident | null>(null);
  const [focusCenter, setFocusCenter] = useState<[number, number] | null>(null);
  const [query, setQuery] = useState('');

  const visibleSegments = useMemo(
    () => roadSegments.filter((s) => riskFilter === 'all' || s.riskLevel === riskFilter),
    [roadSegments, riskFilter]
  );

  const quickList = useMemo(() => {
    const q = query.trim().toLowerCase();
    const segs = visibleSegments
      .filter((s) => !q || s.name.toLowerCase().includes(q) || s.corridor.toLowerCase().includes(q))
      .sort((a, b) => b.riskScore - a.riskScore);
    return segs.slice(0, 12);
  }, [visibleSegments, query]);

  const handlePickSegment = (seg: RoadSegment) => {
    setSelectedSeg(seg);
    setSelectedInc(null);
    setFocusCenter([(seg.lat + seg.endLat) / 2, (seg.lng + seg.endLng) / 2]);
  };

  return (
    <div className="space-y-5">
      <SectionTitle
        title="Geospatial Risk Map"
        subtitle="Interactive roadmap, satellite, terrain, and night view with traffic-style risk corridors, teardrop incident pins, and camera markers."
        action={
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input type="checkbox" checked={showIncidents} onChange={(e) => setShowIncidents(e.target.checked)} className="accent-[#39A9FF]" />
              Incidents ({incidents.length})
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
              <input type="checkbox" checked={showCameras} onChange={(e) => setShowCameras(e.target.checked)} className="accent-[#26D9C8]" />
              Cameras ({cameras.length})
            </label>
            <FilterBar
              ariaLabel="Filter corridors by risk level"
              value={riskFilter}
              onChange={setRiskFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'critical', label: 'Critical' },
                { value: 'high', label: 'High' },
                { value: 'moderate', label: 'Moderate' },
                { value: 'low', label: 'Low' },
              ]}
            />
          </div>
        }
      />

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-9">
          <RiskMap
            segments={visibleSegments}
            incidents={showIncidents ? incidents : []}
            cameras={showCameras ? cameras : []}
            darkMode={theme === 'dark'}
            heightClass="h-[620px]"
            selectedSegmentId={selectedSeg?.id}
            selectedIncidentId={selectedInc?.id}
            focusCenter={focusCenter}
            onSelectSegment={(seg) => {
              setSelectedSeg(seg);
              setSelectedInc(null);
            }}
            onSelectIncident={(inc) => {
              setSelectedInc(inc);
              setSelectedSeg(null);
            }}
          />
        </div>

        <div className="lg:col-span-3 space-y-4">
          <Panel>
            <PanelHeader title="Feature Inspector" icon={<MapPin className="w-4 h-4" />} />
            <div className="p-4 text-xs">
              {selectedSeg ? (
                <div className="space-y-2.5 rg-fade-in">
                  <RiskLabel level={selectedSeg.riskLevel} />
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{selectedSeg.name}</p>
                  <p className="text-slate-500">{selectedSeg.corridor} · {selectedSeg.region}</p>
                  <div className="space-y-1.5 pt-2.5 border-t border-slate-100 dark:border-[#1E2D44]">
                    <div className="flex justify-between"><span className="text-slate-500">Risk Score</span><span className="font-mono tabular-nums font-semibold">{selectedSeg.riskScore}/100</span></div>
                    <div className="flex justify-between"><span className="text-slate-500">Confidence</span><span className="font-mono tabular-nums">{selectedSeg.confidence}%</span></div>
                    <div className="flex justify-between"><span className="text-slate-500">Speed Limit</span><span className="font-mono tabular-nums">{selectedSeg.speedLimitKmh} km/h</span></div>
                    <div className="flex justify-between"><span className="text-slate-500">Traffic Volume</span><span className="font-mono tabular-nums">{selectedSeg.trafficVolume ?? 'Missing'}</span></div>
                    <div className="flex justify-between gap-2"><span className="text-slate-500">Weather</span><span className="truncate text-right">{selectedSeg.weatherCondition || 'Missing'}</span></div>
                    <div className="flex justify-between gap-2"><span className="text-slate-500">Source</span><span className="truncate text-right capitalize">{selectedSeg.dataSource.replace(/_/g, ' ')}</span></div>
                  </div>
                </div>
              ) : selectedInc ? (
                <div className="space-y-2.5 rg-fade-in">
                  <RiskLabel level={selectedInc.severity} />
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{selectedInc.title}</p>
                  <p className="text-slate-500">{selectedInc.locationLabel}</p>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{selectedInc.description}</p>
                  <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100 dark:border-[#1E2D44] capitalize">
                    Status: {selectedInc.status.replace(/_/g, ' ')} · Verified: {selectedInc.humanVerified ? 'Yes' : 'No'}
                  </p>
                </div>
              ) : (
                <p className="text-slate-500 leading-relaxed">
                  Click any corridor or marker on the map—or choose a corridor below—to center and inspect its persisted metrics.
                </p>
              )}
            </div>
          </Panel>

          <Panel className="overflow-hidden">
            <PanelHeader title="Corridor Quick-Jump" subtitle={`${quickList.length} shown`} />
            <div className="p-3 border-b border-slate-100 dark:border-[#1E2D44]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Find corridor..."
                  className={`${FIELD_CLASS} pl-8`}
                />
              </div>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1E2D44]">
              {quickList.length === 0 ? (
                <p className="p-4 text-xs text-slate-500 text-center">No matching corridors.</p>
              ) : (
                quickList.map((seg) => (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => handlePickSegment(seg)}
                    className={`w-full text-left px-4 py-2.5 text-xs hover:bg-slate-50 dark:hover:bg-[#182538]/60 transition-colors cursor-pointer ${
                      selectedSeg?.id === seg.id ? 'bg-[#39A9FF]/10' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate text-slate-900 dark:text-slate-100">{seg.name}</span>
                      <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-500 shrink-0">
                        {seg.riskScore}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
