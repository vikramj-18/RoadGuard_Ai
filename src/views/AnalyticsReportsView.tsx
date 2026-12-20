import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Download, FileText } from 'lucide-react';
import { jsPDF } from 'jspdf';
import Papa from 'papaparse';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import { downloadTextFile, sanitizeCsvRows } from '../lib/exportUtils.ts';
import {
  AlertBanner,
  getChartTheme,
  MetricCard,
  Panel,
  PanelHeader,
  PrimaryButton,
  SecondaryButton,
  SectionTitle,
} from '../components/ui/Primitives.tsx';

export function AnalyticsReportsView() {
  const { roadSegments, incidents, nearMissEvents, behaviourEvents, pedestrianConflicts, scenarios, theme, loadingData } = useRoadguard();
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const chart = getChartTheme(theme);

  const avgRisk = useMemo(
    () => (roadSegments.length ? (roadSegments.reduce((s, r) => s + r.riskScore, 0) / roadSegments.length).toFixed(1) : '0.0'),
    [roadSegments]
  );

  const incidentByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    incidents.forEach((i) => {
      const k = i.category.replace(/_/g, ' ');
      map[k] = (map[k] || 0) + 1;
    });
    return Object.entries(map).map(([name, count]) => ({ name, count }));
  }, [incidents]);

  const topCorridors = useMemo(
    () =>
      [...roadSegments]
        .sort((a, b) => b.riskScore - a.riskScore)
        .slice(0, 8)
        .map((s) => ({
          name: s.name.length > 22 ? `${s.name.slice(0, 22)}…` : s.name,
          riskScore: s.riskScore,
          color:
            s.riskLevel === 'critical'
              ? '#FF5268'
              : s.riskLevel === 'high'
                ? '#FFB84D'
                : s.riskLevel === 'moderate'
                  ? '#39A9FF'
                  : '#38D99B',
        })),
    [roadSegments]
  );

  const scenarioComparison = useMemo(
    () =>
      scenarios.slice(0, 6).map((s) => ({
        name: s.name.slice(0, 20),
        baseline: s.baselineRiskScore,
        simulated: s.simulatedRiskScore,
      })),
    [scenarios]
  );

  const exportJSON = () => {
    const report = {
      generatedAt: new Date().toISOString(),
      disclaimer: 'Contains only persisted workspace records. Synthetic/sample items remain flagged by dataSource/sourceType.',
      summary: {
        corridors: roadSegments.length,
        avgRiskScore: Number(avgRisk),
        incidents: incidents.length,
        nearMisses: nearMissEvents.length,
        behaviourEvents: behaviourEvents.length,
        pedestrianConflicts: pedestrianConflicts.length,
        scenarios: scenarios.length,
      },
      roadSegments,
      incidents,
      nearMissEvents,
      scenarios,
    };
    downloadTextFile('roadguard-safety-report.json', JSON.stringify(report, null, 2), 'application/json');
    setExportNotice('Exported JSON report: roadguard-safety-report.json');
  };

  const exportCSV = () => {
    const safeRows = sanitizeCsvRows(
      roadSegments.map((s) => ({
        id: s.id,
        name: s.name,
        corridor: s.corridor,
        region: s.region,
        riskScore: s.riskScore,
        riskLevel: s.riskLevel,
        confidence: s.confidence,
        weather: s.weatherCondition || 'missing',
        dataSource: s.dataSource,
      }))
    );
    const csv = Papa.unparse(safeRows);
    downloadTextFile('roadguard-corridor-report.csv', csv, 'text/csv;charset=utf-8;');
    setExportNotice(`Exported ${roadSegments.length} corridor(s): roadguard-corridor-report.csv`);
  };

  const exportPDF = () => {
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text('ROADGUARD AI — Road Safety Intelligence Report', 14, 20);
    doc.setFontSize(10);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 28);
    doc.text(`Monitored Corridors: ${roadSegments.length} | Avg Risk Score: ${avgRisk}/100`, 14, 36);
    doc.text(`Incidents: ${incidents.length} | Near-Miss Events: ${nearMissEvents.length} | Pedestrian Conflicts: ${pedestrianConflicts.length}`, 14, 42);
    doc.text('Note: Verify dataSource / calibrated flags before operational decisions.', 14, 50);

    let y = 62;
    doc.setFontSize(12);
    doc.text('Top Risk Corridors', 14, y);
    y += 8;
    doc.setFontSize(9);
    const sorted = roadSegments.slice().sort((a, b) => b.riskScore - a.riskScore).slice(0, 12);
    if (sorted.length === 0) {
      doc.text('No corridor records stored in this workspace yet.', 14, y);
    } else {
      sorted.forEach((s) => {
        const line = `${s.name} — ${s.riskScore}/100 (${s.riskLevel}) [${s.dataSource}]`;
        const wrapped = doc.splitTextToSize(line, 180) as string[];
        if (y + wrapped.length * 5 > 280) {
          doc.addPage();
          y = 20;
        }
        doc.text(wrapped, 14, y);
        y += wrapped.length * 5 + 1.5;
      });
    }
    doc.save('roadguard-safety-report.pdf');
    setExportNotice('Exported PDF report: roadguard-safety-report.pdf');
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Analytics & Reporting"
        subtitle="Cross-module safety metrics and exportable PDF, CSV, and JSON reports derived strictly from stored records."
        action={
          <>
            <SecondaryButton onClick={exportCSV} disabled={roadSegments.length === 0}>
              <Download className="w-3.5 h-3.5" />
              CSV
            </SecondaryButton>
            <SecondaryButton onClick={exportJSON}>
              <Download className="w-3.5 h-3.5" />
              JSON
            </SecondaryButton>
            <PrimaryButton onClick={exportPDF}>
              <FileText className="w-3.5 h-3.5" />
              Export PDF Report
            </PrimaryButton>
          </>
        }
      />

      {exportNotice && <AlertBanner tone="success" message={exportNotice} onDismiss={() => setExportNotice(null)} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard label="Average Corridor Risk" value={`${avgRisk}/100`} tone="primary" loading={loadingData} icon={<BarChart3 className="w-4 h-4" />} />
        <MetricCard label="Total Incidents" value={incidents.length} tone="danger" loading={loadingData} />
        <MetricCard label="Near-Miss Records" value={nearMissEvents.length} tone="warning" loading={loadingData} />
        <MetricCard label="Saved Simulations" value={scenarios.length} tone="cyan" loading={loadingData} />
      </div>

      {/* Top Corridors Ranked Risk Bar Chart */}
      <Panel>
        <PanelHeader title="Top Risk Corridors" subtitle="Highest-scoring persisted road segments (0–100 scale)" />
        <div className="p-5">
          {topCorridors.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-16">No road segment records stored yet.</p>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topCorridors} layout="vertical" margin={{ left: 10, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} horizontal={false} />
                  <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: chart.axis }} />
                  <YAxis type="category" dataKey="name" width={160} tick={{ fontSize: 11, fill: chart.axis }} />
                  <Tooltip contentStyle={chart.tooltipStyle} cursor={{ fill: chart.cursorFill }} />
                  <Bar dataKey="riskScore" name="Risk Score" radius={[0, 4, 4, 0]} maxBarSize={24}>
                    {topCorridors.map((c) => (
                      <Cell key={c.name} fill={c.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </Panel>

      <div className="grid lg:grid-cols-2 gap-6 items-stretch">
        <Panel className="flex flex-col">
          <PanelHeader title="Incidents by Category" subtitle="Distribution across classification types" />
          <div className="p-5 flex-1">
            {incidentByCategory.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-20">No incident records stored yet.</p>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={incidentByCategory}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: chart.axis }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: chart.axis }} />
                    <Tooltip contentStyle={chart.tooltipStyle} cursor={{ fill: chart.cursorFill }} />
                    <Bar dataKey="count" fill="#FF5268" radius={[4, 4, 0, 0]} maxBarSize={42} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Panel>

        <Panel className="flex flex-col">
          <PanelHeader title="Digital Twin Intervention Impact" subtitle="Baseline vs simulated risk score" />
          <div className="p-5 flex-1">
            {scenarioComparison.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-20">Save scenarios in Digital Twin Simulator to compare interventions.</p>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={scenarioComparison}>
                    <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 10, fill: chart.axis }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: chart.axis }} />
                    <Tooltip contentStyle={chart.tooltipStyle} cursor={{ fill: chart.cursorFill }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="baseline" name="Baseline Risk" fill="#FFB84D" radius={[4, 4, 0, 0]} maxBarSize={32} />
                    <Bar dataKey="simulated" name="Simulated Risk" fill="#26D9C8" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
