import { useState, useRef, useMemo } from 'react';
import { API_BASE, useApp } from '@/lib/app-context';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import {
  FileSpreadsheet,
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  X,
  Loader2,
  TableProperties,
  Search,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

const EXPECTED_COLUMNS = [
  'Starting Date',
  'Ending Date',
  'Department Requesting the Booking',
  'Estimated Number of Attendees',
  'Select a Venue(s)',
  'Select the required Time Slot(s)',
  'Contact Person',
  'Name',
  'Event/Activity Title',
];

interface PreviewRow {
  row_number: number;
  starting_date: string;
  ending_date: string;
  department: string;
  attendees: number;
  venue_name: string;
  time_slot: string;
  contact_person: string;
  name: string;
  event_title: string;
  is_duplicate?: boolean;
  will_skip?: boolean;
  warning?: string;
}

interface RowError {
  row_number: number;
  error: string;
}

interface ImportPreviewResult {
  dry_run: boolean;
  import_mode?: string;
  total_rows_scanned?: number;
  valid_rows: number;
  duplicate_rows?: number;
  skipped_duplicate_count?: number;
  skipped_error_count?: number;
  warning_count?: number;
  created_count: number;
  preview_rows: PreviewRow[];
  errors: RowError[];
  error?: string;
}

interface HistoricalBookingImportModalProps {
  onClose: () => void;
}

const PREVIEW_PAGE_SIZE = 50;

export default function HistoricalBookingImportModal({ onClose }: HistoricalBookingImportModalProps) {
  const { token, refreshData } = useApp();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [defaultStatus, setDefaultStatus] = useState<'completed' | 'paid' | 'approved' | 'management_approved' | 'pending'>('completed');
  const [skipConflictCheck, setSkipConflictCheck] = useState(true);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importValidOnly, setImportValidOnly] = useState(false);

  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [previewResult, setPreviewResult] = useState<ImportPreviewResult | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);

  const [previewFilter, setPreviewFilter] = useState<'all' | 'ready' | 'warnings' | 'duplicates'>('all');
  const [previewSearch, setPreviewSearch] = useState('');
  const [previewPage, setPreviewPage] = useState(1);

  const apiBase = API_BASE || 'http://localhost:8000/api';

  const handleDownloadTemplate = async () => {
    setIsDownloadingTemplate(true);
    try {
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Token ${token}`;
      const res = await fetch(`${apiBase}/bookings/import_template/`, { headers });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || data.error || 'Failed to download template');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'moa_historical_bookings_template.xlsx';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Excel template downloaded');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to download Excel template');
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const handleDownloadErrorsCsv = () => {
    if (!previewResult?.errors?.length) return;
    const escapeCsv = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const lines = [
      ['Excel Row Number', 'Validation Error'].map(escapeCsv).join(','),
      ...previewResult.errors.map((err) => [err.row_number, err.error].map(escapeCsv).join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'historical_import_errors.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  };

  const runUpload = async (
    file: File,
    dryRun: boolean,
    opts?: {
      status?: typeof defaultStatus;
      skipConflict?: boolean;
      skipDup?: boolean;
      validOnly?: boolean;
    }
  ) => {
    const targetStatus = opts?.status ?? defaultStatus;
    const targetSkipConflict = opts?.skipConflict ?? skipConflictCheck;
    const targetSkipDup = opts?.skipDup ?? skipDuplicates;
    const targetMode = (opts?.validOnly ?? importValidOnly) ? 'skip_invalid' : 'strict';

    if (dryRun) {
      setIsValidating(true);
    } else {
      setIsImporting(true);
    }
    setFatalError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('default_status', targetStatus);
      formData.append('skip_conflict_check', String(targetSkipConflict));
      formData.append('skip_duplicates', String(targetSkipDup));
      formData.append('import_mode', targetMode);
      formData.append('dry_run', String(dryRun));

      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Token ${token}`;

      const res = await fetch(`${apiBase}/bookings/bulk_import/`, {
        method: 'POST',
        headers,
        body: formData,
      });

      const data: ImportPreviewResult = await res.json().catch(() => ({
        dry_run: dryRun,
        valid_rows: 0,
        created_count: 0,
        preview_rows: [],
        errors: [],
        error: 'Unexpected response from server.',
      }));

      if (!res.ok) {
        setPreviewResult(data.preview_rows || data.errors ? data : null);
        setFatalError(data.error || (data as any).detail || 'Upload failed.');
        if (!dryRun) {
          toast.error(data.error || 'Historical import failed');
        }
        return;
      }

      setPreviewResult(data);
      setPreviewPage(1);

      if (!dryRun) {
        const extraParts: string[] = [];
        if ((data.skipped_duplicate_count || 0) > 0) {
          extraParts.push(`${data.skipped_duplicate_count} duplicate(s) skipped`);
        }
        if ((data.skipped_error_count || 0) > 0) {
          extraParts.push(`${data.skipped_error_count} error row(s) skipped`);
        }
        toast.success(
          `Imported ${data.created_count} historical booking record(s)` +
            (extraParts.length ? ` (${extraParts.join(', ')})` : '')
        );
        refreshData?.();
        if (!data.errors || data.errors.length === 0) {
          onClose();
        }
      }
    } catch (err: any) {
      const msg = err?.message || 'Failed to process spreadsheet';
      setFatalError(msg);
      toast.error(msg);
    } finally {
      setIsValidating(false);
      setIsImporting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setSelectedFile(file);
    setPreviewResult(null);
    setFatalError(null);
    setPreviewFilter('all');
    setPreviewSearch('');
    setPreviewPage(1);
    if (file) {
      runUpload(file, true);
    }
  };

  const filteredPreviewRows = useMemo(() => {
    const rows = previewResult?.preview_rows || [];
    const q = previewSearch.trim().toLowerCase();
    return rows.filter((r) => {
      if (previewFilter === 'ready' && r.will_skip) return false;
      if (previewFilter === 'warnings' && !r.warning) return false;
      if (previewFilter === 'duplicates' && !r.is_duplicate) return false;
      if (!q) return true;
      return `${r.row_number} ${r.department} ${r.venue_name} ${r.name} ${r.contact_person} ${r.event_title}`
        .toLowerCase()
        .includes(q);
    });
  }, [previewResult, previewFilter, previewSearch]);

  const totalPreviewPages = Math.max(1, Math.ceil(filteredPreviewRows.length / PREVIEW_PAGE_SIZE));
  const paginatedPreviewRows = useMemo(() => {
    const start = (previewPage - 1) * PREVIEW_PAGE_SIZE;
    return filteredPreviewRows.slice(start, start + PREVIEW_PAGE_SIZE);
  }, [filteredPreviewRows, previewPage]);

  const canImport = Boolean(
    selectedFile &&
      previewResult &&
      previewResult.valid_rows > 0 &&
      (importValidOnly || previewResult.errors.length === 0) &&
      !isValidating &&
      !isImporting
  );

  return (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200 overflow-y-auto"
      onClick={() => !isImporting && onClose()}
    >
      <div
        className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-5 bg-slate-900 text-white flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 flex items-center justify-center shrink-0">
              <FileSpreadsheet size={22} />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-black tracking-tight">
                Migrate Historical Booking Records
              </h2>
              <p className="text-xs text-slate-300 mt-0.5">
                High-speed batch migration from Excel (.xlsx) or CSV — built for 500+ rows per upload.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1 bg-slate-50/50">
          {/* Step 1: Download Template */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-[#268053] flex items-center gap-1.5">
                  <TableProperties size={14} /> Step 1: Excel Template Columns
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Download the template pre-formatted with the expected columns and reference guide.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={isDownloadingTemplate}
                onClick={handleDownloadTemplate}
                className="border-emerald-300 text-emerald-800 hover:bg-emerald-50 font-bold text-xs shrink-0"
              >
                {isDownloadingTemplate ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5 mr-1.5" />
                )}
                Download Excel Template (.xlsx)
              </Button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {EXPECTED_COLUMNS.map((col, idx) => (
                <span
                  key={col}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700"
                >
                  {idx + 1}. {col}
                </span>
              ))}
            </div>
          </div>

          {/* Step 2: Import Options & File Upload */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-sm space-y-4">
            <p className="text-xs font-black uppercase tracking-widest text-[#268053]">
              Step 2: Configure &amp; Upload Spreadsheet
            </p>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 items-start">
              <div>
                <label
                  htmlFor="historical-import-status"
                  className="block text-[11px] font-black text-slate-600 uppercase tracking-wider mb-1.5"
                >
                  Imported Record Status
                </label>
                <select
                  id="historical-import-status"
                  value={defaultStatus}
                  onChange={(e) => {
                    const next = e.target.value as typeof defaultStatus;
                    setDefaultStatus(next);
                    if (selectedFile) runUpload(selectedFile, true, { status: next });
                  }}
                  className="w-full px-3 py-2 text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053]"
                >
                  <option value="completed">Completed (Historical Archive)</option>
                  <option value="paid">Fully Paid (Confirmed)</option>
                  <option value="approved">VIP Approved</option>
                  <option value="management_approved">MoA Approved</option>
                  <option value="pending">Pending MoA Approval</option>
                </select>
              </div>

              <label className="flex items-start gap-2 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={skipConflictCheck}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setSkipConflictCheck(next);
                    if (selectedFile) runUpload(selectedFile, true, { skipConflict: next });
                  }}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#268053] focus:ring-[#268053]"
                />
                <span className="text-xs text-slate-700 leading-snug">
                  <strong className="block font-bold">Skip slot overlaps</strong>
                  Allow backfilling past/overlapping slots.
                </span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setSkipDuplicates(next);
                    if (selectedFile) runUpload(selectedFile, true, { skipDup: next });
                  }}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#268053] focus:ring-[#268053]"
                />
                <span className="text-xs text-slate-700 leading-snug">
                  <strong className="block font-bold">Skip existing duplicates</strong>
                  Safe re-uploads without double entries.
                </span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={importValidOnly}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setImportValidOnly(next);
                    if (selectedFile) runUpload(selectedFile, true, { validOnly: next });
                  }}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#268053] focus:ring-[#268053]"
                />
                <span className="text-xs text-slate-700 leading-snug">
                  <strong className="block font-bold">Skip bad rows &amp; import valid</strong>
                  Save valid rows even if errors remain.
                </span>
              </label>
            </div>

            <div
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-slate-300 hover:border-[#268053] bg-slate-50/70 hover:bg-emerald-50/30 rounded-xl p-6 text-center cursor-pointer transition-colors"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xlsm,.csv"
                onChange={handleFileChange}
                data-testid="historical-excel-input"
                className="hidden"
              />
              <Upload className="w-8 h-8 text-[#268053] mx-auto mb-2" />
              <p className="text-sm font-bold text-slate-800">
                {selectedFile ? selectedFile.name : 'Click to select your Excel (.xlsx) or CSV (.csv) file'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Supports batch validation, duplicate detection, and atomic bulk insertion for 500+ rows.
              </p>
            </div>

            {isValidating && (
              <div className="flex items-center gap-2 text-xs font-bold text-[#268053]">
                <Loader2 className="w-4 h-4 animate-spin" />
                Validating spreadsheet rows...
              </div>
            )}

            {fatalError && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs text-rose-800 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-black uppercase tracking-wider text-rose-900">Import Notice</p>
                  <p className="mt-0.5">{fatalError}</p>
                </div>
              </div>
            )}
          </div>

          {/* Step 3: Validation Summary & Paginated Preview Table */}
          {previewResult && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-black uppercase tracking-widest text-slate-700">
                    Validation &amp; Batch Summary
                  </p>
                  {previewResult.created_count > 0 && (
                    <p className="text-xs font-bold text-emerald-700 mt-0.5">
                      Successfully imported {previewResult.created_count} booking record(s).
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {typeof previewResult.total_rows_scanned === 'number' && (
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                      {previewResult.total_rows_scanned} Scanned
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <CheckCircle2 size={13} /> {previewResult.valid_rows} Ready
                  </span>
                  {(previewResult.duplicate_rows || 0) > 0 && (
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">
                      {previewResult.duplicate_rows} Duplicate(s)
                    </span>
                  )}
                  {(previewResult.warning_count || 0) > 0 && (
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                      {previewResult.warning_count} Warning(s)
                    </span>
                  )}
                  {previewResult.errors.length > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">
                      <AlertTriangle size={13} /> {previewResult.errors.length} Error(s)
                    </span>
                  )}
                </div>
              </div>

              {previewResult.errors.length > 0 && (
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-black text-rose-900 uppercase tracking-wider">
                      Rows Requiring Attention ({previewResult.errors.length})
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadErrorsCsv}
                      className="h-7 text-[11px] font-bold border-rose-300 text-rose-800 hover:bg-rose-100"
                    >
                      <Download className="w-3 h-3 mr-1" />
                      Download Error Report (.csv)
                    </Button>
                  </div>
                  <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
                    {previewResult.errors.slice(0, 100).map((err, i) => (
                      <p key={i} className="text-xs text-rose-800">
                        <strong className="font-black">Row {err.row_number}:</strong> {err.error}
                      </p>
                    ))}
                    {previewResult.errors.length > 100 && (
                      <p className="text-xs font-bold text-rose-700 italic pt-1">
                        Showing first 100 errors — download the CSV report to inspect all {previewResult.errors.length} errors.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {previewResult.preview_rows.length > 0 && (
                <div className="space-y-3">
                  {/* Search & Filter Controls for 500+ Rows */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['all', `All (${previewResult.preview_rows.length})`],
                          ['ready', `Ready (${previewResult.valid_rows})`],
                          ['warnings', `Warnings (${previewResult.warning_count || 0})`],
                          ['duplicates', `Duplicates (${previewResult.duplicate_rows || 0})`],
                        ] as const
                      ).map(([key, label]) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            setPreviewFilter(key);
                            setPreviewPage(1);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                            previewFilter === key
                              ? 'bg-[#268053] text-white border-[#268053]'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="relative w-full sm:w-64">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={previewSearch}
                        onChange={(e) => {
                          setPreviewSearch(e.target.value);
                          setPreviewPage(1);
                        }}
                        placeholder="Search preview rows..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#268053]/20 focus:border-[#268053]"
                      />
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-[10px] font-black uppercase tracking-wider text-slate-600 sticky top-0">
                        <tr>
                          <th className="px-3 py-2">Row</th>
                          <th className="px-3 py-2">Dates</th>
                          <th className="px-3 py-2">Department</th>
                          <th className="px-3 py-2">Attendees</th>
                          <th className="px-3 py-2">Venue</th>
                          <th className="px-3 py-2">Time Slot</th>
                          <th className="px-3 py-2">Contact / Name</th>
                          <th className="px-3 py-2">Event/Activity Title</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {paginatedPreviewRows.map((r, idx) => (
                          <tr
                            key={`${r.row_number}-${r.venue_name}-${idx}`}
                            className={r.will_skip ? 'bg-slate-50 opacity-60' : 'hover:bg-slate-50'}
                          >
                            <td className="px-3 py-2 font-mono text-slate-500">{r.row_number}</td>
                            <td className="px-3 py-2 whitespace-nowrap font-medium text-slate-700">
                              {r.starting_date}
                              {r.ending_date !== r.starting_date ? ` -> ${r.ending_date}` : ''}
                            </td>
                            <td className="px-3 py-2 text-slate-700">{r.department}</td>
                            <td className="px-3 py-2 font-bold text-slate-800">{r.attendees}</td>
                            <td className="px-3 py-2 font-bold text-emerald-800 whitespace-nowrap">
                              {r.venue_name}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap text-slate-600">{r.time_slot}</td>
                            <td className="px-3 py-2 text-slate-600">
                              <span className="font-semibold text-slate-800 block">{r.name}</span>
                              {r.contact_person && r.contact_person !== r.name && (
                                <span className="text-[11px]">{r.contact_person}</span>
                              )}
                            </td>
                            <td className="px-3 py-2 font-semibold text-slate-900">
                              {r.event_title}
                              {r.warning && (
                                <span className="block text-[10px] text-amber-700 font-semibold mt-0.5">
                                  {r.warning}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {totalPreviewPages > 1 && (
                    <div className="flex items-center justify-between text-xs text-slate-600 pt-1">
                      <span>
                        Showing {(previewPage - 1) * PREVIEW_PAGE_SIZE + 1}-
                        {Math.min(filteredPreviewRows.length, previewPage * PREVIEW_PAGE_SIZE)} of{' '}
                        {filteredPreviewRows.length} rows
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={previewPage === 1}
                          onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                          className="h-7 px-2 text-xs"
                        >
                          <ChevronLeft size={14} /> Prev
                        </Button>
                        <span className="font-bold px-2">
                          Page {previewPage} / {totalPreviewPages}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={previewPage === totalPreviewPages}
                          onClick={() => setPreviewPage((p) => Math.min(totalPreviewPages, p + 1))}
                          className="h-7 px-2 text-xs"
                        >
                          Next <ChevronRight size={14} />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 bg-white border-t border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <p className="text-xs text-slate-500">
            {importValidOnly
              ? 'Valid rows will be saved in batches; invalid rows can be downloaded and fixed separately.'
              : 'All historical rows are validated before atomic batch insertion.'}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={isImporting}
              onClick={onClose}
              className="text-xs font-bold text-slate-600"
            >
              {previewResult?.created_count ? 'Done' : 'Cancel'}
            </Button>
            <Button
              type="button"
              disabled={!canImport}
              onClick={() => selectedFile && runUpload(selectedFile, false)}
              className="bg-[#268053] hover:bg-[#1b5e3a] text-white text-xs font-bold px-5"
            >
              {isImporting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  Importing Batch...
                </>
              ) : (
                `Import ${previewResult?.valid_rows || 0} Record(s)`
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
