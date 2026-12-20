import { useMemo, useState } from 'react';
import { Bot, Play, Search, Send } from 'lucide-react';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  AlertBanner,
  EmptyNotice,
  FIELD_CLASS,
  Panel,
  PanelHeader,
  PrimaryButton,
  RiskLabel,
  SectionTitle,
  StatusLabel,
} from '../components/ui/Primitives.tsx';
import { formatTimestamp } from '../types.ts';

const AGENT_DEFS = [
  { name: 'Traffic Perception Agent', role: 'Frame object & conflict observations' },
  { name: 'Behaviour Intelligence Agent', role: 'Driving pattern indicator review' },
  { name: 'Collision Prediction Agent', role: 'TTC/CPA interpretation & uncertainty' },
  { name: 'Road Risk Intelligence Agent', role: 'Corridor score drivers & interventions' },
  { name: 'Vulnerable Road User Agent', role: 'Pedestrian crossing safety review' },
  { name: 'Emergency Coordination Agent', role: 'Severity & human-auth dispatch guidance' },
  { name: 'Digital Twin Simulation Agent', role: 'Recommended scenario comparisons' },
  { name: 'Central Orchestrator', role: 'Safety-first multi-agent synthesis' },
];

const QUICK_PROMPTS = [
  'Which corridor has the highest risk and why?',
  'Summarize all unverified incidents needing review.',
  'What pedestrian crossing risks require immediate attention?',
];

interface OrchestrationResponse {
  orchestrationId: string;
  overallRiskRating: string;
  unifiedSummary: string;
  recommendations: string[];
  agentRuns: Array<{
    agentName: string;
    status: 'completed' | 'failed' | 'skipped';
    durationMs: number;
    modelUsed: string;
    inputSource: string;
    outputSummary: string;
    errorMessage?: string;
  }>;
}

export function AgentObservatoryView() {
  const {
    roadSegments,
    incidents,
    nearMissEvents,
    behaviourEvents,
    pedestrianConflicts,
    agentExecutions,
    logAgentExecution,
    health,
  } = useRoadguard();

  const geminiHealth = health.find((h) => h.id === 'gemini_ai');
  const [selectedSegId, setSelectedSegId] = useState(roadSegments[0]?.id || '');
  const [running, setRunning] = useState(false);
  const [orchResult, setOrchResult] = useState<OrchestrationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logSearch, setLogSearch] = useState('');

  // Grounded Q&A Analyst Panel
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return agentExecutions
      .filter(
        (ex) =>
          !q ||
          ex.agentName.toLowerCase().includes(q) ||
          ex.outputSummary.toLowerCase().includes(q) ||
          (ex.errorMessage || '').toLowerCase().includes(q)
      )
      .slice(0, 25);
  }, [agentExecutions, logSearch]);

  const handleRunOrchestration = async () => {
    setRunning(true);
    setError(null);
    const seg = roadSegments.find((s) => s.id === selectedSegId) || roadSegments[0];
    try {
      const res = await apiFetch<OrchestrationResponse>('/api/agents/orchestrate', {
        method: 'POST',
        body: JSON.stringify({
          locationLabel: seg?.name || 'Workspace Overview',
          eventContext: `Comprehensive multi-agent safety briefing across ${incidents.length} incident(s), ${nearMissEvents.length} near-miss event(s), and ${pedestrianConflicts.length} pedestrian conflict(s).`,
          requestedAgents: [],
          quantitativeData: {
            selectedSegment: seg || null,
            counts: {
              segments: roadSegments.length,
              incidents: incidents.length,
              nearMisses: nearMissEvents.length,
              behaviourEvents: behaviourEvents.length,
              pedestrianConflicts: pedestrianConflicts.length,
            },
            topNearMisses: nearMissEvents.slice(0, 3),
            recentIncidents: incidents.slice(0, 3),
          },
        }),
      });
      setOrchResult(res);
      for (const run of res.agentRuns) {
        await logAgentExecution({
          agentName: run.agentName,
          status: run.status,
          durationMs: run.durationMs,
          inputSource: run.inputSource,
          outputSummary: run.outputSummary,
          errorMessage: run.errorMessage,
          modelUsed: run.modelUsed,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Orchestration failed.');
    } finally {
      setRunning(false);
    }
  };

  const askQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    setAsking(true);
    setError(null);
    setAnswer(null);
    try {
      const res = await apiFetch<{ answer: string }>('/api/agents/query', {
        method: 'POST',
        body: JSON.stringify({
          question: trimmed,
          contextSnapshot: {
            roadSegments: roadSegments.slice(0, 15).map((s) => ({
              name: s.name,
              riskScore: s.riskScore,
              riskLevel: s.riskLevel,
              weather: s.weatherCondition,
              dataSource: s.dataSource,
            })),
            incidents: incidents.slice(0, 15).map((i) => ({
              title: i.title,
              severity: i.severity,
              status: i.status,
              location: i.locationLabel,
              humanVerified: i.humanVerified,
            })),
            nearMissEvents: nearMissEvents.slice(0, 15).map((n) => ({
              participants: n.participantsSummary,
              ttcSeconds: n.ttcSeconds,
              cpaMeters: n.cpaMeters,
              severity: n.severity,
              calibrated: n.calibrated,
            })),
            pedestrianConflicts: pedestrianConflicts.slice(0, 10),
          },
        }),
      });
      setAnswer(res.answer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Query failed.');
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="AI Agent Observatory"
        subtitle="Orchestration monitor for the 7 specialist agents and Central Coordinator, backed strictly by server-side structured reasoning."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <StatusLabel
              status={geminiHealth?.status === 'operational' ? 'operational' : geminiHealth?.status === 'unconfigured' ? 'unconfigured' : 'idle'}
              label={`AI API: ${geminiHealth?.status || 'checking'}`}
            />
            {roadSegments.length > 0 && (
              <select
                value={selectedSegId}
                onChange={(e) => setSelectedSegId(e.target.value)}
                aria-label="Target corridor context"
                className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#141F30] border border-slate-200 dark:border-[#1E2D44]"
              >
                {roadSegments.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            )}
            <PrimaryButton onClick={() => void handleRunOrchestration()} disabled={running}>
              <Play className="w-3.5 h-3.5" />
              {running ? 'Orchestrating...' : 'Run Multi-Agent Assessment'}
            </PrimaryButton>
          </div>
        }
      />

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      {/* Agent Cards Grid */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {AGENT_DEFS.map((def) => {
          const latest = agentExecutions.find((a) => a.agentName === def.name);
          return (
            <Panel key={def.name} className="p-4 space-y-2.5 flex flex-col justify-between">
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs font-semibold leading-snug text-slate-900 dark:text-slate-100">{def.name}</p>
                  <StatusLabel
                    status={
                      !latest
                        ? 'idle'
                        : latest.status === 'completed'
                          ? 'completed'
                          : latest.status === 'skipped'
                            ? 'skipped'
                            : 'failed'
                    }
                  />
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">{def.role}</p>
              </div>
              {latest && (
                <div className="pt-2 border-t border-slate-100 dark:border-[#1E2D44] text-[11px] text-slate-400 space-y-0.5">
                  <p className="font-mono tabular-nums">{latest.durationMs}ms · {latest.modelUsed}</p>
                  <p className="truncate text-slate-500 dark:text-slate-400">{latest.outputSummary}</p>
                </div>
              )}
            </Panel>
          );
        })}
      </div>

      {/* Unified Synthesis + Grounded Analyst Q&A */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <Panel className="lg:col-span-6 flex flex-col">
          <PanelHeader title="Central Coordinator Synthesis" subtitle="Safety-first multi-agent briefing" />
          <div className="p-5 flex-1">
            {running ? (
              <div className="space-y-3">
                <div className="h-5 w-40 rounded rg-skeleton" />
                <div className="h-20 rounded-lg rg-skeleton" />
                <div className="h-16 rounded-lg rg-skeleton" />
              </div>
            ) : !orchResult ? (
              <EmptyNotice
                icon={<Play className="w-5 h-5" />}
                title="No orchestration run in this session"
                description="Click Run Multi-Agent Assessment above to dispatch structured context across specialist agents concurrently."
              />
            ) : (
              <div className="space-y-3.5 text-xs rg-fade-in">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-slate-400">{orchResult.orchestrationId}</span>
                  <RiskLabel level={orchResult.overallRiskRating} />
                </div>
                <p className="text-slate-700 dark:text-slate-200 leading-relaxed">{orchResult.unifiedSummary}</p>
                {orchResult.recommendations.length > 0 && (
                  <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-[#1E2D44]">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">Prioritized Recommendations</p>
                    {orchResult.recommendations.map((rec, i) => (
                      <p key={i} className="text-slate-600 dark:text-slate-300 leading-relaxed">· {rec}</p>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </Panel>

        <Panel className="lg:col-span-6 flex flex-col">
          <PanelHeader
            title="Grounded Data Analyst"
            subtitle="Answers strictly from your current Firestore records"
            icon={<Bot className="w-4 h-4 text-[#26D9C8]" />}
          />
          <div className="p-5 space-y-4 flex-1 flex flex-col">
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  disabled={asking}
                  onClick={() => void askQuestion(qp)}
                  className="px-2.5 py-1 text-[11px] rounded-md border border-slate-200 dark:border-[#1E2D44] bg-slate-50 dark:bg-[#101827] text-slate-600 dark:text-slate-300 hover:border-[#26D9C8]/60 hover:text-[#0d9488] dark:hover:text-[#26D9C8] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {qp}
                </button>
              ))}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void askQuestion(question);
              }}
              className="flex gap-2"
            >
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a question grounded in your workspace data..."
                className={FIELD_CLASS}
              />
              <PrimaryButton type="submit" disabled={asking || !question.trim()}>
                <Send className="w-3.5 h-3.5" />
                {asking ? 'Asking...' : 'Ask'}
              </PrimaryButton>
            </form>
            {asking && (
              <div className="space-y-2">
                <div className="h-4 w-3/4 rounded rg-skeleton" />
                <div className="h-4 w-full rounded rg-skeleton" />
                <div className="h-4 w-2/3 rounded rg-skeleton" />
              </div>
            )}
            {answer && (
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44] text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed rg-fade-in">
                {answer}
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Execution History Log */}
      <Panel className="overflow-hidden">
        <PanelHeader
          title="Execution Audit Log"
          subtitle={`${filteredLogs.length} entries shown`}
          action={
            <div className="relative w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Filter logs..."
                className={`${FIELD_CLASS} pl-8 py-1.5`}
              />
            </div>
          }
        />
        {filteredLogs.length === 0 ? (
          <p className="p-6 text-xs text-slate-500 text-center">No agent executions match.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 dark:bg-[#101827] text-slate-500">
                <tr>
                  <th className="text-left font-medium px-5 py-3">Agent</th>
                  <th className="text-left font-medium px-4 py-3">Status</th>
                  <th className="text-right font-medium px-4 py-3">Duration</th>
                  <th className="text-left font-medium px-4 py-3">Summary</th>
                  <th className="text-right font-medium px-5 py-3">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1E2D44]">
                {filteredLogs.map((ex) => (
                  <tr key={ex.id} className="hover:bg-slate-50 dark:hover:bg-[#182538]/50 transition-colors">
                    <td className="px-5 py-3 font-medium whitespace-nowrap text-slate-900 dark:text-slate-100">{ex.agentName}</td>
                    <td className="px-4 py-3">
                      <StatusLabel status={ex.status === 'completed' ? 'completed' : ex.status === 'skipped' ? 'skipped' : 'failed'} />
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">{ex.durationMs}ms</td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300 max-w-md truncate" title={ex.errorMessage || ex.outputSummary}>
                      {ex.errorMessage || ex.outputSummary}
                    </td>
                    <td className="px-5 py-3 text-right text-slate-400 whitespace-nowrap font-mono text-[11px]">{formatTimestamp(ex.createdAt)}</td>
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
