import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useFilter } from '../../context/FilterContext';
import { useAuth } from '../../context/AuthContext';
import { useModelRun } from '../../context/ModelRunContext';
import { apiService } from '../../services/apiService';
import { RegionId } from '../../types';
import { 
  Download, 
  MapPin, 
  Calendar, 
  Check,
  AlertCircle,
  Loader2,
} from 'lucide-react';

interface AppHeaderProps {
  isSidebarExpanded: boolean;
}

const MODEL_DOT_COLOR: Record<string, string> = {
  xgboost_baseline: 'bg-[#287A4A]',
  xgboost_tuned: 'bg-[#C58B2A]',
  random_forest: 'bg-[#4C78A8]',
  catboost: 'bg-[#8E44AD]',
  lightgbm: 'bg-[#16A085]',
  svr: 'bg-[#D35400]',
  lstm: 'bg-[#2C3E50]',
};

const MONTH_NAMES_CSV = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const csvCell = (val: unknown): string => {
  const s = val === null || val === undefined ? '' : String(val);
  return `"${s.replace(/"/g, '""')}"`;
};

export const AppHeader: React.FC<AppHeaderProps> = ({ isSidebarExpanded }) => {
  const location = useLocation();
  const isModelComparisonPage = location.pathname.includes('/model-comparison');
  const { selectedRegion, setSelectedRegion, selectedYear, setSelectedYear, currentRegionName, regions, years } = useFilter();
  const { user } = useAuth();
  const {
    selectedRun,
    selectedRunId,
    selectedModelKey,
    availableRuns,
    loading: runsLoading,
    error: runsError,
    selectRun,
  } = useModelRun();
  const [exportNotice, setExportNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const handleExport = async () => {
    if (!selectedRunId || isExporting) {
      setExportNotice({ type: 'err', text: 'Pilih model terlebih dahulu sebelum ekspor.' });
      setTimeout(() => setExportNotice(null), 3500);
      return;
    }

    setIsExporting(true);
    try {
      const [monitoring, insight] = await Promise.all([
        apiService.getRunMonitoring(selectedRunId, selectedRegion, selectedYear),
        apiService.getRunInsight(selectedRunId, selectedRegion, selectedYear).catch(() => null),
      ]);

      const lines: string[] = [
        ['Ringkasan SIPADI', `${currentRegionName} (${selectedYear})`].map(csvCell).join(','),
        ['Model', selectedRun?.modelName || selectedModelKey || ''].map(csvCell).join(','),
        ['Produktivitas Rata-rata (ton/ha)', monitoring.productivity.value ?? ''].map(csvCell).join(','),
        ['NDVI Kanopi', monitoring.ndvi.value ?? ''].map(csvCell).join(','),
        ['Suhu Permukaan LST (C)', monitoring.lst.value ?? ''].map(csvCell).join(','),
        ['Curah Hujan Bulanan (mm/bln)', monitoring.rainfall.value ?? ''].map(csvCell).join(','),
      ];

      if (insight) {
        lines.push(
          ['Kategori Panen', insight.harvestCategory].map(csvCell).join(','),
          ['Ringkasan AI', insight.headlineSummary].map(csvCell).join(','),
        );
        if (insight.monthlyObservations.length > 0) {
          lines.push('');
          lines.push(['Bulan', 'NDVI', 'LST (C)', 'Curah Hujan (mm)', 'Produktivitas (ton/ha)'].map(csvCell).join(','));
          for (const row of insight.monthlyObservations) {
            lines.push(
              [
                MONTH_NAMES_CSV[(row.month - 1) % 12] || `Bulan ${row.month}`,
                row.ndvi ?? '',
                row.lst ?? '',
                row.rainfall ?? '',
                row.productivity ?? '',
              ]
                .map(csvCell)
                .join(','),
            );
          }
        }
      }

      const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
        type: 'text/csv;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `sipadi_${selectedRegion}_${selectedYear}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);

      setExportNotice({
        type: 'ok',
        text: `Unduh selesai: sipadi_${selectedRegion}_${selectedYear}.csv`,
      });
    } catch {
      setExportNotice({
        type: 'err',
        text: 'Gagal mengekspor data dari server.',
      });
    } finally {
      setIsExporting(false);
      setTimeout(() => setExportNotice(null), 4000);
    }
  };

  return (
    <header className={`fixed top-0 left-[72px] ${isSidebarExpanded ? 'lg:left-[240px]' : 'lg:left-[72px]'} right-0 h-16 bg-[#FAF8F2]/95 backdrop-blur-xl border-b border-[#CFDACA] z-40 flex items-center justify-between px-4 sm:px-8 transition-all duration-300`}>
      {/* Left side: Global Filters */}
      <div className="flex items-center gap-3">

        {/* Global Filter Toolbar */}
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          {/* Wilayah Dropdown */}
          <div className="relative flex items-center gap-1.5 bg-[#EFF4EE] border border-[#C8D6C7] rounded-xl px-3 py-1.5 h-9 shadow-xs hover:border-[#287A4A] transition-colors">
            <MapPin className="w-3.5 h-3.5 text-[#287A4A]" />
            <span className="text-[11px] text-[#3C5044] font-medium hidden sm:inline">Wilayah:</span>
            <select
              value={selectedRegion}
              onChange={(e) => setSelectedRegion(e.target.value as RegionId)}
              className="bg-transparent text-xs font-bold text-[#182B20] focus:outline-hidden cursor-pointer pr-1"
            >
              {regions.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          {/* Tahun Dropdown */}
          <div className="relative flex items-center gap-1.5 bg-[#EFF4EE] border border-[#C8D6C7] rounded-xl px-3 py-1.5 h-9 shadow-xs hover:border-[#287A4A] transition-colors">
            <Calendar className="w-3.5 h-3.5 text-[#287A4A]" />
            <span className="text-[11px] text-[#3C5044] font-medium hidden sm:inline">Tahun:</span>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="bg-transparent text-xs font-bold text-[#182B20] focus:outline-hidden cursor-pointer pr-1"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          {!isModelComparisonPage && (
            <div
              className="relative flex items-center gap-1.5 bg-[#EFF4EE] border border-[#C8D6C7] rounded-xl px-3 py-1.5 h-9 shadow-xs hover:border-[#287A4A] transition-colors"
              title={runsError || `Batch ${availableRuns[0]?.uploadBatchId || 'tidak tersedia'}`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  (selectedModelKey && MODEL_DOT_COLOR[selectedModelKey]) || 'bg-[#287A4A]'
                }`}
              />
              <span className="text-[11px] text-[#566A5D] font-medium hidden sm:inline">Model:</span>
              <select
                aria-label="Pilih model training"
                value={selectedRunId || ''}
                onChange={(event) => selectRun(event.target.value)}
                disabled={runsLoading || availableRuns.length === 0}
                className="max-w-[120px] bg-transparent text-xs font-bold text-[#182B20] focus:outline-hidden cursor-pointer disabled:cursor-not-allowed disabled:opacity-70"
              >
                <option value="" disabled>
                  {runsLoading ? 'Memuat run…' : 'Belum tersedia'}
                </option>
                {availableRuns.map((run) => (
                  <option key={run.runId} value={run.runId}>
                    {run.modelName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Right side: Export & Profile */}
      <div className="flex items-center gap-3">
        {/* Export Notification Toast */}
        {exportNotice && (
          <div
            className={`hidden md:flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold animate-fade-in shadow-xs border ${
              exportNotice.type === 'ok'
                ? 'bg-[#EDF4E5] border-[#C8DDAF] text-[#164A32]'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {exportNotice.type === 'ok' ? (
              <Check className="w-3.5 h-3.5 text-[#287A4A]" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 text-red-700" />
            )}
            <span>{exportNotice.text}</span>
          </div>
        )}

        {/* Export Button (No Arrow icon) */}
        <button
          type="button"
          onClick={handleExport}
          disabled={isExporting || !selectedRunId}
          className="flex items-center gap-2 px-3.5 py-1.5 bg-[#287A4A] text-white text-xs font-bold rounded-xl shadow-xs hover:bg-[#1E5D38] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          {isExporting ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          <span className="hidden sm:inline">{isExporting ? 'Mengekspor…' : 'Ekspor CSV'}</span>
        </button>

        {/* User Initial Circle */}
        <div
          title={user ? `Masuk sebagai: ${user.name}` : 'Petugas Sawah'}
          className="w-8 h-8 rounded-full bg-[#164A32] text-white text-xs font-bold flex items-center justify-center border-2 border-[#C8DDAF] shadow-xs cursor-default"
        >
          {user?.avatarInitials || 'WS'}
        </div>
      </div>
    </header>
  );
};
