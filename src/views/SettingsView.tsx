import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, limit, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { RefreshCw, Search, ShieldCheck, UserCheck } from 'lucide-react';
import { db } from '../lib/firebase.ts';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import {
  AlertBanner,
  FIELD_CLASS,
  Panel,
  PanelHeader,
  SecondaryButton,
  SectionTitle,
  StatusLabel,
} from '../components/ui/Primitives.tsx';
import { formatTimestamp, type UserRole } from '../types.ts';

interface RoleRow {
  uid: string;
  role: UserRole;
  active: boolean;
}

const ROLE_CAPS: Array<{ role: string; desc: string }> = [
  { role: 'Viewer', desc: 'Read-only access to dashboards, maps, and analytics.' },
  { role: 'Analyst', desc: 'Log incidents, behaviour/pedestrian reviews, and run simulations.' },
  { role: 'Emergency Coordinator', desc: 'Human-authorized emergency workflow transitions & hospital routing.' },
  { role: 'Traffic Authority', desc: 'Configure corridor risk factor weights and view operational audit logs.' },
  { role: 'Super Admin', desc: 'Full workspace control including RBAC role assignments.' },
];

export function SettingsView() {
  const { user, profile, role, isAdmin, isAuthority, health, refreshHealth, auditLogs, writeAuditLog } = useRoadguard();
  const [roleRows, setRoleRows] = useState<RoleRow[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');

  useEffect(() => {
    if (!isAdmin) return;
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'userRoles'), limit(50)));
        setRoleRows(snap.docs.map((d) => d.data() as RoleRow));
      } catch (err) {
        setRoleRows([]);
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load role assignments.');
      }
    })();
  }, [isAdmin]);

  const handleRecheck = async () => {
    setRefreshing(true);
    setErrorMsg(null);
    try {
      await refreshHealth();
      setStatusMsg('Integration health statuses refreshed.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to refresh integration health.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleRoleChange = async (uid: string, nextRole: UserRole) => {
    setErrorMsg(null);
    setStatusMsg(null);
    if (uid === user?.uid && nextRole !== 'super_admin') {
      setErrorMsg('Self-demotion is blocked to prevent locking out the last Super Admin account.');
      return;
    }
    try {
      await updateDoc(doc(db, 'userRoles', uid), { role: nextRole, updatedAt: serverTimestamp() });
      setRoleRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, role: nextRole } : r)));
      await writeAuditLog('rbac_role_changed', uid, `Role changed to ${nextRole}`);
      setStatusMsg(`Updated role for ${uid} to ${nextRole}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update role assignment.');
    }
  };

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs
      .filter(
        (l) =>
          !q ||
          l.action.toLowerCase().includes(q) ||
          l.actorEmail.toLowerCase().includes(q) ||
          l.details.toLowerCase().includes(q)
      )
      .slice(0, 25);
  }, [auditLogs, auditSearch]);

  const operationalCount = health.filter((h) => h.status === 'operational').length;

  const initials = (profile?.displayName || 'OP')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Administration, Settings & Integration Health"
        subtitle="Honest live connectivity status for all external services, RBAC role management, and immutable operational audit logs."
        action={
          <SecondaryButton onClick={() => void handleRecheck()} disabled={refreshing}>
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Re-check Integrations
          </SecondaryButton>
        }
      />

      {statusMsg && <AlertBanner tone="success" message={statusMsg} onDismiss={() => setStatusMsg(null)} />}
      {errorMsg && <AlertBanner tone="error" message={errorMsg} onDismiss={() => setErrorMsg(null)} />}

      {/* Integration Health (fixed honest StatusLabel instead of RiskLabel!) */}
      <Panel className="overflow-hidden">
        <PanelHeader
          title="External Service Integration Status"
          subtitle={`${operationalCount} of ${health.length} services operational`}
          icon={<ShieldCheck className="w-4 h-4 text-[#26D9C8]" />}
        />
        <div className="divide-y divide-slate-100 dark:divide-[#1E2D44]">
          {health.length === 0 ? (
            <p className="p-6 text-xs text-slate-500">Checking external integration health...</p>
          ) : (
            health.map((item) => (
              <div key={item.id} className="px-5 py-3.5 flex flex-wrap items-start justify-between gap-3 text-xs hover:bg-slate-50/70 dark:hover:bg-[#182538]/40 transition-colors">
                <div className="space-y-1 max-w-2xl">
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{item.name}</p>
                  <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{item.detail}</p>
                  {item.envVar && item.status !== 'operational' && (
                    <p className="text-[11px] font-mono text-slate-400">Env var: {item.envVar}</p>
                  )}
                </div>
                <StatusLabel
                  status={
                    item.status === 'operational'
                      ? 'operational'
                      : item.status === 'unconfigured'
                        ? 'unconfigured'
                        : 'unavailable'
                  }
                />
              </div>
            ))
          )}
        </div>
      </Panel>

      {/* Current User Profile + Role Matrix */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <Panel className="lg:col-span-5 flex flex-col">
          <PanelHeader title="Active Operator Profile" icon={<UserCheck className="w-4 h-4" />} />
          <div className="p-5 flex-1 space-y-4 text-xs">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-xl bg-[#39A9FF]/12 border border-[#39A9FF]/35 flex items-center justify-center font-mono text-sm font-semibold text-[#0284c7] dark:text-[#39A9FF] shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{profile?.displayName || '—'}</p>
                <p className="font-mono text-[11px] text-slate-500 truncate">{profile?.email || '—'}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 dark:border-[#1E2D44]">
              <div>
                <p className="text-slate-500">Assigned Role</p>
                <p className="mt-0.5 font-semibold capitalize text-[#0284c7] dark:text-[#39A9FF]">{role.replace(/_/g, ' ')}</p>
              </div>
              <div>
                <p className="text-slate-500">Department</p>
                <p className="mt-0.5 font-medium text-slate-800 dark:text-slate-200">{profile?.department || 'Operations'}</p>
              </div>
            </div>
          </div>
        </Panel>

        <Panel className="lg:col-span-7 flex flex-col">
          <PanelHeader title="Role Capability Matrix" subtitle="Access privileges enforced by server & database rules" />
          <div className="divide-y divide-slate-100 dark:divide-[#1E2D44] text-xs flex-1">
            {ROLE_CAPS.map((rc) => (
              <div key={rc.role} className="px-5 py-2.5 flex flex-wrap sm:flex-nowrap items-baseline justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100 w-44 shrink-0">{rc.role}</span>
                <span className="text-slate-500 dark:text-slate-400 flex-1">{rc.desc}</span>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      {/* RBAC Role Management (Super Admin only) */}
      {isAdmin && (
        <Panel className="overflow-hidden">
          <PanelHeader title="User Role Management (RBAC)" subtitle={`${roleRows.length} account(s)`} />
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#101827] text-slate-500">
                <tr>
                  <th className="text-left font-medium px-5 py-3">User UID</th>
                  <th className="text-left font-medium px-4 py-3">Status</th>
                  <th className="text-left font-medium px-5 py-3">Role Assignment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E2D44]">
                {roleRows.map((row) => (
                  <tr key={row.uid} className="hover:bg-slate-50 dark:hover:bg-[#182538]/50">
                    <td className="px-5 py-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">{row.uid}</td>
                    <td className="px-4 py-3">
                      <StatusLabel status={row.active ? 'active' : 'offline'} label={row.active ? 'Active' : 'Disabled'} />
                    </td>
                    <td className="px-5 py-3">
                      <select
                        value={row.role}
                        onChange={(e) => void handleRoleChange(row.uid, e.target.value as UserRole)}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44] outline-none focus:border-[#39A9FF]"
                      >
                        <option value="viewer">viewer</option>
                        <option value="analyst">analyst</option>
                        <option value="emergency_coordinator">emergency_coordinator</option>
                        <option value="traffic_authority">traffic_authority</option>
                        <option value="super_admin">super_admin</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {/* Audit Log */}
      {isAuthority && (
        <Panel className="overflow-hidden">
          <PanelHeader
            title="Immutable Operational Audit Log"
            subtitle={`${filteredLogs.length} entries shown`}
            action={
              <div className="relative w-52">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Search audit log..."
                  className={`${FIELD_CLASS} pl-8 py-1.5`}
                />
              </div>
            }
          />
          {filteredLogs.length === 0 ? (
            <p className="p-6 text-xs text-slate-500 text-center">No audit entries match.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-[#101827] text-slate-500">
                  <tr>
                    <th className="text-left font-medium px-5 py-3">Action</th>
                    <th className="text-left font-medium px-4 py-3">Actor</th>
                    <th className="text-left font-medium px-4 py-3">Details</th>
                    <th className="text-right font-medium px-5 py-3">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1E2D44]">
                  {filteredLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-[#182538]/50">
                      <td className="px-5 py-3 font-mono font-medium whitespace-nowrap">{log.action}</td>
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">{log.actorEmail}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300 max-w-md truncate" title={log.details}>{log.details}</td>
                      <td className="px-5 py-3 text-right text-slate-400 whitespace-nowrap font-mono text-[11px]">{formatTimestamp(log.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
