import { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, getDocs, limit, query, serverTimestamp } from 'firebase/firestore';
import { Check, Download, FileWarning, MessageSquare, Plus, Search } from 'lucide-react';
import Papa from 'papaparse';
import { db } from '../lib/firebase.ts';
import { downloadTextFile, sanitizeCsvRows } from '../lib/exportUtils.ts';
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
import { formatTimestamp, type Incident, type IncidentComment, type IncidentStatus } from '../types.ts';

const STATUS_FLOW: IncidentStatus[] = [
  'reported',
  'under_verification',
  'verified',
  'response_recommended',
  'response_initiated',
  'resolved',
  'closed',
];

export function IncidentsView() {
  const { incidents, roadSegments, user, profile, canEdit, isAdmin, loadingData, createIncident, updateIncident } = useRoadguard();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sevFilter, setSevFilter] = useState<'all' | 'critical' | 'high' | 'medium' | 'low'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [comments, setComments] = useState<IncidentComment[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [posting, setPosting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<Incident['category']>('near_miss');
  const [severity, setSeverity] = useState<Incident['severity']>('high');
  const [locationLabel, setLocationLabel] = useState('');
  const [lat, setLat] = useState(11.0168);
  const [lng, setLng] = useState(76.9558);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return incidents.filter((inc) => {
      const matchQ = !q || inc.title.toLowerCase().includes(q) || inc.locationLabel.toLowerCase().includes(q);
      const matchS = statusFilter === 'all' || inc.status === statusFilter;
      const matchSev = sevFilter === 'all' || inc.severity === sevFilter;
      return matchQ && matchS && matchSev;
    });
  }, [incidents, search, statusFilter, sevFilter]);

  const active = filtered.find((i) => i.id === selectedId) || filtered[0] || null;
  const activeStageIdx = active ? STATUS_FLOW.indexOf(active.status) : -1;

  const openCount = incidents.filter((i) => i.status !== 'resolved' && i.status !== 'closed').length;
  const verifiedCount = incidents.filter((i) => i.humanVerified).length;
  const criticalCount = incidents.filter((i) => i.severity === 'critical').length;

  useEffect(() => {
    if (!active) {
      setComments([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'incidents', active.id, 'comments'), limit(30)));
        if (!cancelled) {
          setComments(snap.docs.map((d) => ({ id: d.id, ...(d.data() as IncidentComment) })));
        }
      } catch {
        if (!cancelled) setComments([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active?.id]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) return;
    setError(null);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      setError('Coordinates must be valid (latitude -90 to 90, longitude -180 to 180).');
      return;
    }
    try {
      await createIncident({
        title: title.trim(),
        description: description.trim(),
        category,
        severity,
        status: 'reported',
        segmentId: roadSegments[0]?.id,
        locationLabel: locationLabel.trim() || roadSegments[0]?.name || 'Manual Coordinate Entry',
        lat,
        lng,
        source: 'manual_report',
        confidence: 100,
        humanVerified: false,
      });
      setTitle('');
      setDescription('');
      setLocationLabel('');
      setShowCreate(false);
      setFeedback('Incident reported and added to the verification queue.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create incident.');
    }
  };

  const handleUpdateIncident = async (id: string, patch: Partial<Incident>) => {
    setError(null);
    try {
      await updateIncident(id, patch);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update incident.');
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !user || !commentBody.trim() || !canEdit) return;
    setPosting(true);
    setError(null);
    try {
      const body = commentBody.trim();
      const docRef = await addDoc(collection(db, 'incidents', active.id, 'comments'), {
        authorUid: user.uid,
        authorName: profile?.displayName || user.email || 'Analyst',
        body: body.slice(0, 1500),
        createdAt: serverTimestamp(),
      });
      setComments((prev) => [
        ...prev,
        { id: docRef.id, authorUid: user.uid, authorName: profile?.displayName || 'Analyst', body, createdAt: new Date() },
      ]);
      setCommentBody('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post review note.');
    } finally {
      setPosting(false);
    }
  };

  const handleExportCsv = () => {
    const safeRows = sanitizeCsvRows(
      filtered.map((i) => ({
        id: i.id,
        title: i.title,
        category: i.category,
        severity: i.severity,
        status: i.status,
        location: i.locationLabel,
        lat: i.lat,
        lng: i.lng,
        source: i.source,
        humanVerified: i.humanVerified,
      }))
    );
    const csv = Papa.unparse(safeRows);
    downloadTextFile('roadguard-incidents.csv', csv, 'text/csv;charset=utf-8;');
    setFeedback(`Exported ${filtered.length} incident record(s) to roadguard-incidents.csv.`);
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Incident Management"
        subtitle="Full lifecycle review queue with human verification gates, internal analyst comments, and CSV export."
        action={
          <>
            <SecondaryButton onClick={handleExportCsv} disabled={filtered.length === 0}>
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </SecondaryButton>
            {canEdit && (
              <PrimaryButton onClick={() => setShowCreate((v) => !v)}>
                <Plus className="w-3.5 h-3.5" />
                Report Incident
              </PrimaryButton>
            )}
          </>
        }
      />

      {feedback && <AlertBanner tone="success" message={feedback} onDismiss={() => setFeedback(null)} />}
      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Total Incidents" value={incidents.length} tone="primary" loading={loadingData} icon={<FileWarning className="w-4 h-4" />} />
        <MetricCard label="Open / Active" value={openCount} tone={openCount > 0 ? 'warning' : 'success'} loading={loadingData} />
        <MetricCard label="Human Verified" value={verifiedCount} tone="cyan" loading={loadingData} />
        <MetricCard label="Critical Severity" value={criticalCount} tone={criticalCount > 0 ? 'danger' : 'neutral'} loading={loadingData} />
      </div>

      {showCreate && (
        <Panel className="rg-scale-in">
          <PanelHeader title="Report New Incident" />
          <form onSubmit={(e) => void handleCreate(e)} className="p-5 grid sm:grid-cols-4 gap-4 text-xs">
            <label className="sm:col-span-2 space-y-1.5">
              <span className="text-slate-500 font-medium">Title</span>
              <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Concise incident headline" className={FIELD_CLASS} />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Category</span>
              <select value={category} onChange={(e) => setCategory(e.target.value as Incident['category'])} className={FIELD_CLASS}>
                <option value="collision">Collision</option>
                <option value="near_miss">Near miss</option>
                <option value="pedestrian_conflict">Pedestrian conflict</option>
                <option value="hazardous_driving">Hazardous driving</option>
                <option value="road_hazard">Road hazard</option>
                <option value="infrastructure_fault">Infrastructure fault</option>
                <option value="weather_disruption">Weather disruption</option>
              </select>
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Severity</span>
              <select value={severity} onChange={(e) => setSeverity(e.target.value as Incident['severity'])} className={FIELD_CLASS}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </label>
            <label className="sm:col-span-2 space-y-1.5">
              <span className="text-slate-500 font-medium">Location Label</span>
              <input value={locationLabel} onChange={(e) => setLocationLabel(e.target.value)} placeholder="Street / Intersection" className={FIELD_CLASS} />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Latitude</span>
              <input type="number" step="0.0001" value={lat} onChange={(e) => setLat(Number(e.target.value))} className={`${FIELD_CLASS} font-mono`} />
            </label>
            <label className="space-y-1.5">
              <span className="text-slate-500 font-medium">Longitude</span>
              <input type="number" step="0.0001" value={lng} onChange={(e) => setLng(Number(e.target.value))} className={`${FIELD_CLASS} font-mono`} />
            </label>
            <label className="sm:col-span-4 space-y-1.5">
              <span className="text-slate-500 font-medium">Description</span>
              <textarea required rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className={FIELD_CLASS} />
            </label>
            <div className="sm:col-span-4 flex justify-end gap-2">
              <SecondaryButton type="button" onClick={() => setShowCreate(false)}>Cancel</SecondaryButton>
              <PrimaryButton type="submit">Create Incident</PrimaryButton>
            </div>
          </form>
        </Panel>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search incidents..."
            className={`${FIELD_CLASS} pl-9 bg-white dark:bg-[#141F30]`}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by lifecycle status"
          className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#141F30] border border-slate-200 dark:border-[#1E2D44]"
        >
          <option value="all">All statuses</option>
          {STATUS_FLOW.map((st) => (
            <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>
          ))}
        </select>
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

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <Panel className="lg:col-span-7 overflow-hidden">
          <PanelHeader title="Incident Queue" subtitle={`${filtered.length} matching`} />
          {filtered.length === 0 ? (
            <div className="p-6">
              <EmptyNotice
                icon={<FileWarning className="w-5 h-5" />}
                title="No matching incidents"
                description="Report an incident above or adjust your search, status, or severity filters."
              />
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#1E2D44] max-h-[560px] overflow-y-auto">
              {filtered.map((inc) => (
                <button
                  key={inc.id}
                  type="button"
                  onClick={() => setSelectedId(inc.id)}
                  className={`w-full text-left px-5 py-4 hover:bg-slate-50 dark:hover:bg-[#182538]/60 transition-colors cursor-pointer ${
                    active?.id === inc.id ? 'bg-[#39A9FF]/10' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium truncate text-slate-900 dark:text-slate-100">{inc.title}</span>
                    <RiskLabel level={inc.severity} />
                  </div>
                  <p className="mt-1 text-xs text-slate-500 capitalize">
                    {inc.status.replace(/_/g, ' ')} · {inc.locationLabel} · {inc.humanVerified ? 'Human verified' : 'Unverified'} · {formatTimestamp(inc.createdAt)}
                  </p>
                </button>
              ))}
            </div>
          )}
        </Panel>

        <Panel className="lg:col-span-5">
          <PanelHeader title="Lifecycle Inspector" />
          <div className="p-5 space-y-4 text-xs">
            {!active ? (
              <p className="text-slate-500">Select an incident to inspect lifecycle controls and comments.</p>
            ) : (
              <div className="space-y-4 rg-fade-in">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-slate-400">{active.id}</span>
                    <RiskLabel level={active.severity} />
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{active.title}</h3>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{active.description}</p>
                  <p className="text-[11px] text-slate-500 font-mono tabular-nums capitalize">
                    Source: {active.source.replace(/_/g, ' ')} · Conf: {active.confidence}%
                  </p>
                </div>

                {/* Visual 7-stage Lifecycle Progress Bar */}
                <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-[#1E2D44]">
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span className="capitalize">Stage: <strong className="text-slate-900 dark:text-slate-100">{active.status.replace(/_/g, ' ')}</strong></span>
                    <span className="font-mono tabular-nums">{activeStageIdx + 1} / {STATUS_FLOW.length}</span>
                  </div>
                  <div className="grid grid-cols-7 gap-1" role="progressbar" aria-valuenow={activeStageIdx + 1} aria-valuemin={1} aria-valuemax={STATUS_FLOW.length}>
                    {STATUS_FLOW.map((st, idx) => (
                      <div
                        key={st}
                        title={st.replace(/_/g, ' ')}
                        className={`h-1.5 rounded-full transition-colors ${
                          idx <= activeStageIdx ? 'bg-[#39A9FF]' : 'bg-slate-200 dark:bg-[#1E2D44]'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {canEdit && (active.status !== 'closed' || isAdmin) && (
                  <div className="pt-3 border-t border-slate-200 dark:border-[#1E2D44] space-y-3">
                    <label className="block space-y-1.5">
                      <span className="text-slate-500 font-medium">Lifecycle Status</span>
                      <select
                        value={active.status}
                        onChange={(e) => void handleUpdateIncident(active.id, { status: e.target.value as IncidentStatus })}
                        className={FIELD_CLASS}
                      >
                        {STATUS_FLOW.map((st) => (
                          <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>
                        ))}
                      </select>
                    </label>
                    <SecondaryButton
                      onClick={() => void handleUpdateIncident(active.id, { humanVerified: !active.humanVerified })}
                      className={active.humanVerified ? 'border-[#38D99B]/45 text-[#059669] dark:text-[#38D99B]' : ''}
                    >
                      <Check className="w-3.5 h-3.5" />
                      {active.humanVerified ? 'Verified (Click to Revoke)' : 'Verify Incident (Human Review)'}
                    </SecondaryButton>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-[#1E2D44] space-y-3">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                    <MessageSquare className="w-3.5 h-3.5 text-[#39A9FF]" aria-hidden="true" />
                    <span>Internal Review Notes ({comments.length})</span>
                  </div>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {comments.map((c, idx) => (
                      <div key={c.id || idx} className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44]">
                        <p className="text-[11px] font-medium text-slate-400">
                          {c.authorName} · {formatTimestamp(c.createdAt)}
                        </p>
                        <p className="mt-1 text-slate-700 dark:text-slate-200 leading-relaxed">{c.body}</p>
                      </div>
                    ))}
                    {comments.length === 0 && <p className="text-slate-500">No review notes posted yet.</p>}
                  </div>
                  {canEdit && (
                    <form onSubmit={(e) => void handleAddComment(e)} className="flex gap-2">
                      <input
                        value={commentBody}
                        onChange={(e) => setCommentBody(e.target.value)}
                        placeholder="Add internal review note..."
                        className={FIELD_CLASS}
                      />
                      <PrimaryButton type="submit" disabled={posting || !commentBody.trim()}>
                        {posting ? '...' : 'Post'}
                      </PrimaryButton>
                    </form>
                  )}
                </div>
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
