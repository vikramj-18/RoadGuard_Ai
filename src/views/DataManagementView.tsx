import { useState } from 'react';
import Papa from 'papaparse';
import { Database, Trash2, Upload } from 'lucide-react';
import { useRoadguard } from '../context/RoadguardContext.tsx';
import {
  AlertBanner,
  EmptyNotice,
  Panel,
  PanelHeader,
  PrimaryButton,
  SecondaryButton,
  SectionTitle,
  StatusLabel,
} from '../components/ui/Primitives.tsx';
import { formatTimestamp } from '../types.ts';

export function DataManagementView() {
  const { dataImports, canEdit, createIncident, recordDataImport, seedSampleDataset } = useRoadguard();
  const [previewRows, setPreviewRows] = useState<Array<Record<string, string>>>([]);
  const [fileName, setFileName] = useState('');
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const parseCsvFile = (file: File) => {
    setError(null);
    setMessage(null);
    if (file.size > 5 * 1024 * 1024) {
      setError('CSV file exceeds the 5 MB client preview limit.');
      return;
    }
    setFileName(file.name);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        setPreviewRows((results.data || []).slice(0, 20));
      },
      error: (err) => setError(`CSV parse error: ${err.message}`),
    });
  };

  const handleCsvSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) parseCsvFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) parseCsvFile(file);
  };

  const handleImportIncidents = async () => {
    if (!canEdit || previewRows.length === 0) return;
    setImporting(true);
    setError(null);
    try {
      let count = 0;
      let skipped = 0;
      for (const row of previewRows.slice(0, 10)) {
        const rawLat = row.lat ?? row.latitude;
        const rawLng = row.lng ?? row.longitude;
        const hasLat = rawLat !== undefined && String(rawLat).trim() !== '';
        const hasLng = rawLng !== undefined && String(rawLng).trim() !== '';
        const lat = hasLat ? Number(rawLat) : 11.0168;
        const lng = hasLng ? Number(rawLng) : 76.9558;
        if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
          skipped += 1;
          continue;
        }
        const title = row.title || row.description || `Imported record ${count + 1}`;
        await createIncident({
          title: String(title).slice(0, 180),
          description: String(row.description || title).slice(0, 1000),
          category: 'road_hazard',
          severity: row.severity === 'critical' || row.severity === 'high' || row.severity === 'low' ? row.severity : 'medium',
          status: 'reported',
          locationLabel: String(row.location || row.corridor || 'CSV Import'),
          lat,
          lng,
          source: 'csv_import',
          confidence: 80,
          humanVerified: false,
        });
        count += 1;
      }
      if (count > 0) {
        await recordDataImport({
          fileName: fileName || 'upload.csv',
          dataType: 'csv_incidents',
          recordCount: count,
          status: 'completed',
          summary: `Imported ${count} incident row(s) from validated CSV${skipped > 0 ? ` (${skipped} skipped due to invalid coordinates)` : ''}.`,
        });
      }
      if (count === 0 && skipped > 0) {
        setError(`No rows imported: all ${skipped} row(s) contained invalid coordinates (lat -90..90, lng -180..180).`);
      } else {
        setMessage(
          `Successfully imported ${count} incident record(s) into Firestore${skipped > 0 ? ` (${skipped} row(s) skipped due to invalid coordinates).` : '.'}`
        );
      }
      setPreviewRows([]);
      setFileName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleSeed = async () => {
    setImporting(true);
    setError(null);
    try {
      await seedSampleDataset();
      setMessage('Explicitly labeled synthetic test dataset loaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed loading sample dataset.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Data Management & Ingestion"
        subtitle="Import CSV accident datasets, review expected schemas, inspect upload history, or load the labeled synthetic test dataset."
        action={
          canEdit ? (
            <PrimaryButton onClick={() => void handleSeed()} disabled={importing}>
              <Database className="w-3.5 h-3.5" />
              {importing ? 'Loading...' : 'Load Sample Test Dataset'}
            </PrimaryButton>
          ) : undefined
        }
      />

      {message && <AlertBanner tone="success" message={message} onDismiss={() => setMessage(null)} />}
      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError(null)} />}

      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <Panel className="lg:col-span-6 flex flex-col">
          <PanelHeader title="CSV Incident Dataset Upload" subtitle="Imports up to 10 rows per batch" icon={<Upload className="w-4 h-4" />} />
          <div className="p-5 space-y-4 flex-1">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center p-8 border border-dashed rounded-xl transition-colors cursor-pointer ${
                dragging
                  ? 'border-[#39A9FF] bg-[#39A9FF]/10'
                  : 'border-slate-300 dark:border-[#1E2D44] bg-slate-50/50 dark:bg-[#101827]/50 hover:border-[#39A9FF]/60'
              }`}
            >
              <Upload className="w-5 h-5 text-[#39A9FF] mb-2" aria-hidden="true" />
              <span className="text-xs font-medium text-slate-900 dark:text-slate-100">
                {fileName || 'Drop a CSV file here, or click to browse'}
              </span>
              <span className="text-[11px] text-slate-500 mt-1">
                Accepts standard UTF-8 CSV files with header row
              </span>
              <input type="file" accept=".csv,text/csv" onChange={handleCsvSelect} className="sr-only" />
            </label>

            <div className="border border-slate-200 dark:border-[#1E2D44] rounded-lg overflow-hidden text-[11px]">
              <div className="px-3 py-2 bg-slate-50 dark:bg-[#101827] font-medium text-slate-500">Expected Columns</div>
              <div className="px-3 py-2.5 flex flex-wrap gap-x-4 gap-y-1 font-mono text-slate-700 dark:text-slate-300">
                <span>title</span>
                <span>description</span>
                <span>severity</span>
                <span>location</span>
                <span>lat</span>
                <span>lng</span>
              </div>
            </div>

            {previewRows.length > 0 && (
              <div className="space-y-3 rg-fade-in">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500">Previewing {previewRows.length} row(s)</span>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewRows([]);
                      setFileName('');
                    }}
                    className="inline-flex items-center gap-1 text-slate-400 hover:text-[#FF5268] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Clear
                  </button>
                </div>
                <div className="max-h-48 overflow-auto border border-slate-200 dark:border-[#1E2D44] rounded-lg">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 dark:bg-[#101827]">
                      <tr>
                        {Object.keys(previewRows[0]).slice(0, 5).map((k) => (
                          <th key={k} className="text-left px-3 py-2 font-medium text-slate-500 whitespace-nowrap">{k}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#1E2D44]">
                      {previewRows.slice(0, 5).map((row, idx) => (
                        <tr key={idx}>
                          {Object.keys(previewRows[0]).slice(0, 5).map((k) => (
                            <td key={k} className="px-3 py-2 truncate max-w-[140px]">{row[k]}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {canEdit && (
                  <div className="flex gap-2">
                    <PrimaryButton onClick={() => void handleImportIncidents()} disabled={importing}>
                      {importing ? 'Importing...' : `Import ${Math.min(10, previewRows.length)} Rows to Incidents`}
                    </PrimaryButton>
                    <SecondaryButton
                      onClick={() => {
                        setPreviewRows([]);
                        setFileName('');
                      }}
                    >
                      Cancel
                    </SecondaryButton>
                  </div>
                )}
              </div>
            )}
          </div>
        </Panel>

        <Panel className="lg:col-span-6 flex flex-col">
          <PanelHeader title="Import History" subtitle={`${dataImports.length} batch(es)`} icon={<Database className="w-4 h-4" />} />
          <div className="flex-1 p-5">
            {dataImports.length === 0 ? (
              <EmptyNotice
                icon={<Database className="w-5 h-5" />}
                title="No imports recorded yet"
                description="Upload a CSV file or load the sample dataset to create your first persistent ingestion audit entry."
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-[#1E2D44] max-h-96 overflow-y-auto">
                {dataImports.map((imp) => (
                  <div key={imp.id} className="py-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium truncate text-slate-900 dark:text-slate-100">{imp.fileName}</span>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-[11px] font-mono tabular-nums text-slate-500">{imp.recordCount} recs</span>
                        <StatusLabel status={imp.status === 'completed' ? 'completed' : imp.status === 'failed' ? 'failed' : 'idle'} />
                      </div>
                    </div>
                    <p className="text-slate-500 leading-relaxed">{imp.summary}</p>
                    <p className="text-[11px] text-slate-400 font-mono">
                      {imp.dataType} · {formatTimestamp(imp.createdAt)}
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
