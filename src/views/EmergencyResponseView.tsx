import { useState } from 'react';
import { Hospital, Navigation, ShieldAlert, Siren } from 'lucide-react';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import { apiFetch } from '../lib/api.ts';
import { RiskMap, type MapHospital } from '../components/RiskMap.tsx';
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
} from '../components/ui/Primitives.tsx';

interface RouteResponse {
  source: string;
  live: boolean;
  distanceKm: number;
  durationMin: number;
  coordinates: Array<[number, number]>;
  note: string;
}

export function EmergencyResponseView() {
  const { incidents, roadSegments, theme, canEdit, updateIncident, pushNotification } = useRoadguard();
  const [selectedIncId, setSelectedIncId] = useState<string>(incidents[0]?.id || '');
  const [hospitals, setHospitals] = useState<MapHospital[]>([]);
  const [selectedHospital, setSelectedHospital] = useState<MapHospital | null>(null);
  const [route, setRoute] = useState<RouteResponse | null>(null);
  const [loadingHosp, setLoadingHosp] = useState(false);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [humanAuthChecked, setHumanAuthChecked] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeIncident = incidents.find((i) => i.id === selectedIncId) || incidents[0];

  const currentStep = !activeIncident ? 0 : route ? 3 : hospitals.length > 0 ? 2 : 1;

  const handleFindHospitals = async () => {
    if (!activeIncident) return;
    setLoadingHosp(true);
    setError(null);
    setRoute(null);
    try {
      const res = await apiFetch<{ live: boolean; hospitals: MapHospital[]; error?: string }>(
        `/api/emergency/hospitals?lat=${activeIncident.lat}&lng=${activeIncident.lng}&radius=10000`
      );
      setHospitals(res.hospitals || []);
      if (res.error) setError(res.error);
      if (!res.error && res.hospitals.length === 0) {
        setStatusMsg('No hospital facilities returned by OpenStreetMap Overpass within 10km.');
      } else if (res.hospitals.length > 0) {
        setStatusMsg(`Found ${res.hospitals.length} hospital facilities from OpenStreetMap Overpass.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hospital lookup failed.');
    } finally {
      setLoadingHosp(false);
    }
  };

  const handleRouteToHospital = async (h: MapHospital) => {
    if (!activeIncident) return;
    setSelectedHospital(h);
    setLoadingRoute(true);
    setError(null);
    try {
      const res = await apiFetch<RouteResponse>('/api/emergency/route', {
        method: 'POST',
        body: JSON.stringify({
          fromLat: activeIncident.lat,
          fromLng: activeIncident.lng,
          toLat: h.lat,
          toLng: h.lng,
        }),
      });
      setRoute(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Routing failed.');
    } finally {
      setLoadingRoute(false);
    }
  };

  const handleAuthorizeResponse = async () => {
    if (!activeIncident || !humanAuthChecked || !canEdit) return;
    setError(null);
    try {
      await updateIncident(activeIncident.id, {
        status: 'response_initiated',
        recommendedHospital: selectedHospital?.name || activeIncident.recommendedHospital || 'Pending selection',
        humanVerified: true,
      });
      await pushNotification(
        'Emergency workflow initiated (human authorized)',
        `${activeIncident.title} -> ${selectedHospital?.name || 'manual dispatch review'}. No external ambulance was auto-contacted.`,
        'emergency_update',
        'critical'
      );
      setStatusMsg('Workflow updated to Response Initiated. Remember: external emergency services are never contacted automatically.');
      setHumanAuthChecked(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to authorize response workflow.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Emergency Response & Hospital Coordination"
        subtitle="Real OpenStreetMap hospital discovery and OSRM route comparison. Human authorization is strictly required for response workflow transitions; no external dispatch is triggered automatically."
      />

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}
      {statusMsg && <AlertBanner tone="info" message={statusMsg} onDismiss={() => setStatusMsg(null)} />}

      {incidents.length === 0 ? (
        <EmptyNotice
          icon={<Siren className="w-5 h-5" />}
          title="No incidents available for coordination"
          description="Report an incident or load the sample dataset to query real hospitals and emergency routes."
        />
      ) : (
        <>
          {/* Clean 3-Step Workflow Progression */}
          <div className="grid sm:grid-cols-3 gap-3 text-xs">
            {[
              { step: 1, title: 'Select Active Incident', desc: activeIncident ? activeIncident.title : 'Choose incident' },
              { step: 2, title: 'Discover & Route Hospital', desc: route ? `${route.distanceKm} km · ~${route.durationMin} min` : hospitals.length > 0 ? `${hospitals.length} facilities found` : 'Query OpenStreetMap' },
              { step: 3, title: 'Human Authorization', desc: activeIncident?.status === 'response_initiated' ? 'Response initiated' : 'Sign-off strictly required' },
            ].map((s) => (
              <div
                key={s.step}
                className={`p-3.5 rounded-xl border transition-colors ${
                  currentStep >= s.step
                    ? 'bg-white dark:bg-[#141F30] border-[#39A9FF]/45'
                    : 'bg-slate-50/70 dark:bg-[#101827]/60 border-slate-200 dark:border-[#1E2D44]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span className={`w-5 h-5 rounded-md font-mono text-[11px] font-semibold flex items-center justify-center ${
                    currentStep >= s.step ? 'bg-[#39A9FF]/15 text-[#0284c7] dark:text-[#39A9FF]' : 'bg-slate-200 dark:bg-[#1E2D44] text-slate-500'
                  }`}>
                    {s.step}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{s.title}</span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500 truncate pl-7">{s.desc}</p>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-12 gap-6 items-start">
            <Panel className="lg:col-span-5 flex flex-col">
              <PanelHeader title="Coordination Console" icon={<Siren className="w-4 h-4" />} />
              <div className="p-5 space-y-4 text-xs">
                <label className="block space-y-1.5">
                  <span className="text-slate-500 font-medium">Select Active Incident</span>
                  <select
                    value={activeIncident?.id || ''}
                    onChange={(e) => {
                      setSelectedIncId(e.target.value);
                      setRoute(null);
                      setSelectedHospital(null);
                    }}
                    className={FIELD_CLASS}
                  >
                    {incidents.map((i) => (
                      <option key={i.id} value={i.id}>
                        [{i.severity}] {i.title}
                      </option>
                    ))}
                  </select>
                </label>

                {activeIncident && (
                  <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44] space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">{activeIncident.title}</span>
                      <RiskLabel level={activeIncident.severity} />
                    </div>
                    <p className="text-slate-500 capitalize">
                      {activeIncident.locationLabel} · Status: {activeIncident.status.replace(/_/g, ' ')}
                    </p>
                    <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {activeIncident.lat.toFixed(4)}, {activeIncident.lng.toFixed(4)}
                    </p>
                  </div>
                )}

                <PrimaryButton onClick={() => void handleFindHospitals()} disabled={loadingHosp} className="w-full">
                  <Hospital className="w-3.5 h-3.5" />
                  {loadingHosp ? 'Querying OpenStreetMap Overpass...' : 'Discover Nearby Hospitals'}
                </PrimaryButton>

                {hospitals.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-[#1E2D44]">
                    <div className="flex items-center justify-between">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">Verified OSM Facilities</p>
                      <span className="text-[11px] font-mono text-slate-400">{hospitals.length} found</span>
                    </div>
                    <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-[#1E2D44]">
                      {hospitals.map((h) => {
                        const isPicked = selectedHospital?.id === h.id;
                        return (
                          <div
                            key={h.id}
                            className={`py-2.5 px-2 -mx-2 rounded-lg flex items-center justify-between gap-2 transition-colors ${
                              isPicked ? 'bg-[#39A9FF]/10' : 'hover:bg-slate-50 dark:hover:bg-[#182538]/50'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="font-medium truncate text-slate-900 dark:text-slate-100">{h.name}</p>
                              <p className="text-[11px] text-slate-500 font-mono tabular-nums">{h.distanceKm} km straight-line</p>
                            </div>
                            <SecondaryButton onClick={() => void handleRouteToHospital(h)} disabled={loadingRoute} className="py-1.5 px-3">
                              <Navigation className="w-3 h-3" />
                              {loadingRoute && isPicked ? 'Routing...' : 'Route'}
                            </SecondaryButton>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {route && (
                  <div className="p-3.5 rounded-lg border border-[#26D9C8]/40 bg-[#26D9C8]/10 space-y-1 rg-fade-in">
                    <p className="font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                      {route.live ? 'OSRM Driving Route' : 'Haversine Fallback Estimate'}: {route.distanceKm} km · ~{route.durationMin} min
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">{route.note}</p>
                  </div>
                )}

                {canEdit && activeIncident && activeIncident.status !== 'closed' && (
                  <div className="p-3.5 rounded-lg border border-[#FFB84D]/40 bg-[#FFB84D]/8 space-y-3">
                    <div className="flex items-start gap-2 text-[#d97706] dark:text-[#FFB84D]">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <p className="text-[11px] leading-relaxed">
                        Human authorization checkpoint: confirm this incident requires response workflow initiation. External dispatch services are never contacted automatically.
                      </p>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                      <input type="checkbox" checked={humanAuthChecked} onChange={(e) => setHumanAuthChecked(e.target.checked)} className="accent-[#39A9FF]" />
                      <span>I authorize updating status to Response Initiated</span>
                    </label>
                    <PrimaryButton onClick={() => void handleAuthorizeResponse()} disabled={!humanAuthChecked} className="w-full">
                      Authorize Response Workflow
                    </PrimaryButton>
                  </div>
                )}
              </div>
            </Panel>

            <div className="lg:col-span-7">
              <RiskMap
                segments={roadSegments}
                incidents={activeIncident ? [activeIncident] : []}
                hospitals={hospitals}
                routeCoords={route?.coordinates}
                darkMode={theme === 'dark'}
                heightClass="h-[560px]"
                selectedIncidentId={activeIncident?.id}
                focusCenter={activeIncident ? [activeIncident.lat, activeIncident.lng] : null}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
