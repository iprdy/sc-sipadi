import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Award, CheckSquare, GitCompareArrows, Square } from 'lucide-react';
import { useFilter } from '../context/FilterContext';
import { useModelRun } from '../context/ModelRunContext';
import { apiService } from '../services/apiService';
import { ModelMetrics, ModelPrediction, TrainingRun } from '../types';
import {
  ModelChartPoint,
  ModelErrorChart,
  ModelPredictionChart,
} from '../components/charts/ModelEvaluationCharts';

const METRICS: Array<{
  key: keyof ModelMetrics;
  label: string;
  hint: string;
  direction: string;
  percent?: boolean;
}> = [
  { key: 'mae', label: 'MAE', hint: 'Rata-rata selisih absolut prediksi (ku/ha)', direction: 'Makin kecil makin baik' },
  { key: 'rmse', label: 'RMSE', hint: 'Akar rata-rata kuadrat galat, peka terhadap selisih besar (ku/ha)', direction: 'Makin kecil makin baik' },
  { key: 'r2', label: 'R²', hint: 'Kecocokan variasi data yang dijelaskan model (0–1)', direction: 'Makin dekat 1 makin baik' },
  { key: 'bias', label: 'Bias', hint: 'Kecenderungan rata-rata prediksi terlalu tinggi (+) atau rendah (-)', direction: 'Makin dekat 0 makin baik' },
  { key: 'wape_pct', label: 'WAPE', hint: 'Persentase kesalahan absolut berbobot total panen', direction: 'Makin kecil makin baik', percent: true },
  { key: 'mape_nonzero_pct', label: 'MAPE', hint: 'Rata-rata persentase selisih per observasi', direction: 'Makin kecil makin baik', percent: true },
  { key: 'smape_pct', label: 'SMAPE', hint: 'Rata-rata persentase selisih simetris', direction: 'Makin kecil makin baik', percent: true },
];

const MODEL_UI: Record<
  string,
  { shortLabel: string; accent: string; badge: string; color: string }
> = {
  xgboost_baseline: {
    shortLabel: 'XGBoost Baseline',
    accent: 'border-[#C8DDAF]',
    badge: 'bg-[#EDF4E5] text-[#164A32]',
    color: '#287A4A',
  },
  xgboost_tuned: {
    shortLabel: 'XGBoost Tuned',
    accent: 'border-[#EADBAC]',
    badge: 'bg-[#FFF4DE] text-[#765A18]',
    color: '#C58B2A',
  },
  random_forest: {
    shortLabel: 'Random Forest',
    accent: 'border-[#C9D8E8]',
    badge: 'bg-[#EAF1F8] text-[#31577D]',
    color: '#4C78A8',
  },
  catboost: {
    shortLabel: 'CatBoost',
    accent: 'border-[#DCCCE8]',
    badge: 'bg-[#F3ECF8] text-[#5B2C6F]',
    color: '#8E44AD',
  },
  lightgbm: {
    shortLabel: 'LightGBM',
    accent: 'border-[#BCE3DA]',
    badge: 'bg-[#E6F7F3] text-[#116453]',
    color: '#16A085',
  },
  svr: {
    shortLabel: 'SVR',
    accent: 'border-[#EED2BC]',
    badge: 'bg-[#FDF0E6] text-[#873600]',
    color: '#D35400',
  },
  lstm: {
    shortLabel: 'LSTM (12 Bulan)',
    accent: 'border-[#CBD5DF]',
    badge: 'bg-[#ECF1F6] text-[#2C3E50]',
    color: '#2C3E50',
  },
};

const FALLBACK_PALETTE = ['#287A4A', '#C58B2A', '#4C78A8', '#8E44AD', '#16A085', '#D35400', '#2C3E50'];

const getModelVisual = (run: TrainingRun, idx: number) => {
  if (run.modelKey && MODEL_UI[run.modelKey]) {
    return MODEL_UI[run.modelKey];
  }
  return {
    shortLabel: run.modelName,
    accent: 'border-[#C8DDAF]',
    badge: 'bg-[#EDF4E5] text-[#164A32]',
    color: FALLBACK_PALETTE[idx % FALLBACK_PALETTE.length],
  };
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

const metricText = (metrics: ModelMetrics | null, key: keyof ModelMetrics, percent = false) => {
  const value = metrics?.[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${value.toFixed(3)}${percent ? '%' : ''}`;
};

const formatKuHa = (value: number | null | undefined) =>
  typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(2)} ku/ha` : '—';

interface AlignedMultiRow {
  key: string;
  Kabupaten: string;
  Tahun: number;
  Bulan: number;
  Origin: string;
  Produktivitas: number | null;
  byRun: Record<string, { prediction: number | null; error: number | null }>;
}

function alignMultiModelPredictions(
  entries: Array<{ run: TrainingRun; predictions: ModelPrediction[] }>,
): AlignedMultiRow[] {
  const rowMap = new Map<string, AlignedMultiRow>();

  for (const { run, predictions } of entries) {
    for (const row of predictions) {
      const obsKey = `${row.Kabupaten.trim().toLocaleLowerCase()}|${row.Tahun}|${row.Bulan}`;
      let existing = rowMap.get(obsKey);
      if (!existing) {
        existing = {
          key: obsKey,
          Kabupaten: row.Kabupaten,
          Tahun: row.Tahun,
          Bulan: row.Bulan,
          Origin: row.Origin,
          Produktivitas: row.Produktivitas,
          byRun: {},
        };
        rowMap.set(obsKey, existing);
      } else if (existing.Produktivitas === null && row.Produktivitas !== null) {
        existing.Produktivitas = row.Produktivitas;
      }
      existing.byRun[run.runId] = {
        prediction: row.Prediksi,
        error: row.Error,
      };
    }
  }

  return [...rowMap.values()].sort(
    (left, right) => left.Tahun - right.Tahun || left.Bulan - right.Bulan,
  );
}

export const ModelComparisonPage: React.FC = () => {
  const { selectedRegion, currentRegionName } = useFilter();
  const {
    availableRuns,
    selectedUploadBatchId,
    loading: runsLoading,
    error: runsError,
  } = useModelRun();

  const [selectionState, setSelectionState] = useState<{
    batchId: string | null;
    ids: string[];
  } | null>(null);
  const [metricSplit, setMetricSplit] = useState<'final' | 'temporal'>('final');
  const [alignedRows, setAlignedRows] = useState<AlignedMultiRow[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedRunIds = useMemo(() => {
    const validIds = new Set(availableRuns.map((run) => run.runId));
    if (selectionState && selectionState.batchId === selectedUploadBatchId) {
      return selectionState.ids.filter((id) => validIds.has(id));
    }
    return availableRuns.slice(0, Math.min(2, availableRuns.length)).map((run) => run.runId);
  }, [availableRuns, selectionState, selectedUploadBatchId]);

  const selectedRuns = useMemo(() => {
    const idSet = new Set(selectedRunIds);
    return availableRuns.filter((run) => idSet.has(run.runId));
  }, [availableRuns, selectedRunIds]);

  const rankedSelectedRuns = useMemo(() => {
    return selectedRuns
      .map((run, idx) => ({
        run,
        visual: getModelVisual(run, idx),
        r2: run.finalTestMetrics?.r2 ?? run.temporalValidationMetrics?.r2 ?? null,
        mae: run.finalTestMetrics?.mae ?? run.temporalValidationMetrics?.mae ?? null,
      }))
      .sort((a, b) => (b.r2 ?? -Infinity) - (a.r2 ?? -Infinity));
  }, [selectedRuns]);

  const bestSelected = rankedSelectedRuns[0] ?? null;

  const requestKey =
    selectedRuns.length >= 2
      ? `${selectedRuns.map((r) => r.runId).join('|')}@${selectedRegion}`
      : null;

  useEffect(() => {
    let active = true;
    if (!requestKey || selectedRuns.length < 2) {
      return () => {
        active = false;
      };
    }

    Promise.all(
      selectedRuns.map(async (run) => {
        const response = await apiService.getRunPredictions(run.runId, selectedRegion);
        return { run, predictions: response.predictions };
      }),
    )
      .then((entries) => {
        if (!active) return;
        setError(null);
        setAlignedRows(alignMultiModelPredictions(entries));
      })
      .catch((reason: unknown) => {
        if (active) {
          setAlignedRows([]);
          setError(reason instanceof Error ? reason.message : 'Prediksi perbandingan gagal dimuat.');
        }
      })
      .finally(() => {
        if (active) setLoadedKey(requestKey);
      });

    return () => {
      active = false;
    };
  }, [requestKey, selectedRuns, selectedRegion]);

  const toggleRun = (runId: string) => {
    const exists = selectedRunIds.includes(runId);
    const nextIds = exists
      ? selectedRunIds.filter((id) => id !== runId)
      : [...selectedRunIds, runId];
    setSelectionState({ batchId: selectedUploadBatchId, ids: nextIds });
  };

  const selectAllRuns = () => {
    setSelectionState({
      batchId: selectedUploadBatchId,
      ids: availableRuns.map((run) => run.runId),
    });
  };

  const resetDefaultRuns = () => {
    setSelectionState({
      batchId: selectedUploadBatchId,
      ids: availableRuns.slice(0, Math.min(2, availableRuns.length)).map((run) => run.runId),
    });
  };

  const chartData = useMemo<ModelChartPoint[]>(() => {
    return alignedRows.map((row) => {
      const point: ModelChartPoint = {
        period: `${MONTHS[row.Bulan - 1]} ${row.Tahun}`,
        actual: row.Produktivitas,
      };
      for (const run of selectedRuns) {
        const entry = row.byRun[run.runId];
        point[`pred_${run.runId}`] = entry ? entry.prediction : null;
        point[`err_${run.runId}`] = entry ? entry.error : null;
      }
      return point;
    });
  }, [alignedRows, selectedRuns]);

  const predictionSeries = useMemo(
    () =>
      selectedRuns.map((run, idx) => {
        const vis = getModelVisual(run, idx);
        return {
          key: `pred_${run.runId}`,
          name: vis.shortLabel,
          color: vis.color,
        };
      }),
    [selectedRuns],
  );

  const errorSeries = useMemo(
    () =>
      selectedRuns.map((run, idx) => {
        const vis = getModelVisual(run, idx);
        return {
          key: `err_${run.runId}`,
          name: `${vis.shortLabel} Error`,
          color: vis.color,
        };
      }),
    [selectedRuns],
  );

  if (runsLoading && availableRuns.length === 0) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center gap-3">
        <span className="h-8 w-8 animate-spin rounded-full border-3 border-[#287A4A] border-t-transparent" />
        <span className="text-sm text-[#5F7061]">Memuat batch model terbaru...</span>
      </div>
    );
  }

  if (availableRuns.length < 2) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center gap-3 text-center">
        <AlertCircle className="h-8 w-8 text-amber-700" />
        <p className="max-w-xl text-sm text-[#5F7061]">
          {runsError || 'Perbandingan memerlukan minimal dua model dari satu batch upload yang sama.'}
        </p>
      </div>
    );
  }

  return (
    <div className="flex animate-fade-in flex-col gap-6 pb-8">
      {/* Page Header */}
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="h-3.5 w-3.5 rounded-full bg-[#164A32] ring-4 ring-[#C5D8C7]/60" />
          <h1 className="text-2xl font-extrabold tracking-tight text-[#164A32] sm:text-3xl">
            PERBANDINGAN MODEL
          </h1>
          <span className="ml-auto rounded-full border border-[#C8D6C7] bg-[#ECF3EC] px-3.5 py-1 text-xs sm:text-[13px] font-bold text-[#164A32]">
            {selectedRuns.length} dari {availableRuns.length} model dipilih
          </span>
        </div>
        <p className="max-w-3xl text-sm leading-relaxed text-[#354A3E] sm:text-[15px]">
          Pilih model yang ingin dibandingkan untuk melihat tingkat ketepatan tebakan panen di wilayah{' '}
          <strong className="text-[#164A32]">{currentRegionName}</strong> pada uji tahun 2025.
        </p>
      </section>

      {/* Panel Checkbox Pemilihan Model */}
      <section className="rounded-2xl border border-[#C8D6C7] bg-[#FAF8F2] p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDE5DC] pb-3.5">
          <div>
            <h2 className="text-[15px] font-extrabold text-[#164A32]">
              Pilih Model untuk Dibandingkan
            </h2>
            <p className="mt-0.5 text-[13px] text-[#4C6253]">
              Centang minimal 2 model agar grafik, peringkat ketepatan, dan rincian metriknya dapat tampil.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={selectAllRuns}
              className="rounded-xl border border-[#B8D0B9] bg-[#ECF3EC] px-3.5 py-2 text-[13px] font-bold text-[#164A32] transition-colors hover:bg-[#DFECD2] cursor-pointer"
            >
              Pilih Semua ({availableRuns.length})
            </button>
            <button
              type="button"
              onClick={resetDefaultRuns}
              className="rounded-xl border border-[#D4DFD2] bg-white px-3.5 py-2 text-[13px] font-semibold text-[#3C5343] transition-colors hover:bg-[#EFF4EE] cursor-pointer"
            >
              Reset 2 Model
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {availableRuns.map((run, idx) => {
            const checked = selectedRunIds.includes(run.runId);
            const vis = getModelVisual(run, idx);
            const r2Val = run.finalTestMetrics?.r2;
            const r2Pct = typeof r2Val === 'number' && Number.isFinite(r2Val) ? `${(r2Val * 100).toFixed(1)}%` : '—';
            return (
              <label
                key={run.runId}
                className={`flex items-start gap-3 rounded-xl border p-3.5 transition-all cursor-pointer select-none ${
                  checked
                    ? `${vis.accent} bg-white shadow-xs`
                    : 'border-[#DEE6DD] bg-[#F3F5F1] opacity-80 hover:opacity-100'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleRun(run.runId)}
                  className="sr-only"
                />
                <span className="mt-0.5 shrink-0">
                  {checked ? (
                    <CheckSquare className="h-5 w-5" style={{ color: vis.color }} />
                  ) : (
                    <Square className="h-5 w-5 text-[#8A9B8E]" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: vis.color }}
                    />
                    <span className="truncate text-[14px] font-bold text-[#164A32]">
                      {vis.shortLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] text-[#4A6151]">
                    Kecocokan: <strong className="text-[#164A32]">{r2Pct}</strong>
                  </p>
                </div>
              </label>
            );
          })}
        </div>
      </section>

      {selectedRuns.length < 2 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-[#E5D5B5] bg-[#FAF8F2] p-8 text-center">
          <AlertCircle className="h-8 w-8 text-[#946416]" />
          <p className="text-[15px] font-bold text-[#164A32]">
            Pilih minimal 2 model pada kotak centang di atas
          </p>
          <p className="text-sm text-[#4C6253]">
            Saat ini baru {selectedRuns.length} model yang dicentang. Centang satu model lagi untuk melihat perbandingan.
          </p>
        </div>
      ) : (
        <>
          {/* Kartu Ringkasan Utama Hijau Penuh */}
          {bestSelected && (
            <section className="rounded-2xl bg-[#164A32] p-6 text-white shadow-md">
              <div className="flex flex-wrap items-center gap-2.5 text-[#D8EEB8]">
                <Award className="h-5 w-5 shrink-0" />
                <span className="text-xs font-bold uppercase tracking-wider">
                  Ringkasan Ketepatan Model (Uji 2025)
                </span>
              </div>
              <p className="mt-2.5 text-[15px] sm:text-base leading-relaxed text-white">
                Dari <strong>{selectedRuns.length} model</strong> yang dibandingkan,{' '}
                <strong className="text-[#E3F5C8]">{bestSelected.visual.shortLabel}</strong> memiliki
                tebakan paling mendekati hasil panen asli
                {typeof bestSelected.r2 === 'number' && (
                  <>
                    {' '}dengan tingkat kecocokan pola sebesar{' '}
                    <strong>{(bestSelected.r2 * 100).toFixed(1)}%</strong>
                  </>
                )}
                {typeof bestSelected.mae === 'number' && (
                  <>
                    {' '}dan rata-rata selisih tebakan sekitar{' '}
                    <strong>±{(bestSelected.mae / 10).toFixed(2)} ton/ha</strong> ({bestSelected.mae.toFixed(2)} ku/ha)
                  </>
                )}
                .
              </p>
            </section>
          )}

          {/* Peringkat Ketepatan Model (Visual Leaderboard Bar) */}
          <section className="rounded-2xl border border-[#C8D6C7] bg-[#FAF8F2] p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#DDE5DC] pb-3">
              <div>
                <h2 className="text-[15px] sm:text-base font-extrabold text-[#164A32]">
                  Peringkat Ketepatan Model Terpilih
                </h2>
                <p className="mt-0.5 text-[13px] text-[#4C6253]">
                  Semakin penuh batangnya, semakin akurat tebakan model mengikuti hasil panen nyata.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              {rankedSelectedRuns.map(({ run, visual, r2, mae }, rankIdx) => {
                const pct =
                  typeof r2 === 'number' && Number.isFinite(r2)
                    ? Math.max(0, Math.min(100, r2 * 100))
                    : 0;
                const r2Display =
                  typeof r2 === 'number' && Number.isFinite(r2) ? `${(r2 * 100).toFixed(1)}%` : '—';
                const maeTonDisplay =
                  typeof mae === 'number' && Number.isFinite(mae)
                    ? `±${(mae / 10).toFixed(2)} ton/ha (${mae.toFixed(2)} ku/ha)`
                    : '—';

                return (
                  <div
                    key={run.runId}
                    className="rounded-xl border border-[#DDE5DC] bg-white p-3.5 sm:p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-xs font-extrabold ${
                            rankIdx === 0
                              ? 'bg-[#164A32] text-white'
                              : 'bg-[#ECF3EC] text-[#164A32]'
                          }`}
                        >
                          #{rankIdx + 1}
                        </span>
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: visual.color }}
                        />
                        <span className="text-[14px] sm:text-[15px] font-bold text-[#164A32]">
                          {visual.shortLabel}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[#3E5545]">
                        <span>
                          Kecocokan: <strong className="text-[#164A32]">{r2Display}</strong>
                        </span>
                        <span>
                          Rata-rata selisih: <strong className="text-[#164A32]">{maeTonDisplay}</strong>
                        </span>
                      </div>
                    </div>

                    <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[#E8EFE7]">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${pct.toFixed(1)}%`,
                          backgroundColor: visual.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* BAGIAN INTI: Perbandingan Metrik Evaluasi (TIDAK DIUBAH) */}
          <section className="rounded-2xl border border-[#D8E3CC] bg-[#FFFDF7] p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-[#164A32]">Perbandingan Metrik Evaluasi</h2>
                <p className="text-xs text-[#5F7061]">
                  Arahkan kursor atau baca keterangan di bawah tiap metrik (10 ku/ha = 1 ton/ha).
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-[#D8E3CC] bg-[#FAF7F0] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setMetricSplit('final')}
                  className={`rounded-lg px-3 py-1.5 font-bold transition-colors cursor-pointer ${
                    metricSplit === 'final'
                      ? 'bg-[#164A32] text-white'
                      : 'text-[#5F7061] hover:text-[#164A32]'
                  }`}
                >
                  Final Test 2025
                </button>
                <button
                  type="button"
                  onClick={() => setMetricSplit('temporal')}
                  className={`rounded-lg px-3 py-1.5 font-bold transition-colors cursor-pointer ${
                    metricSplit === 'temporal'
                      ? 'bg-[#164A32] text-white'
                      : 'text-[#5F7061] hover:text-[#164A32]'
                  }`}
                >
                  Temporal Validation
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="bg-[#EDF4E5] text-[#164A32]">
                  <tr>
                    <th className="px-3 py-2.5">Metrik &amp; Arti</th>
                    {selectedRuns.map((run, idx) => {
                      const vis = getModelVisual(run, idx);
                      return (
                        <th key={run.runId} className="px-3 py-2.5">
                          <span className="inline-flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: vis.color }}
                            />
                            {vis.shortLabel}
                          </span>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {METRICS.map((metric) => (
                    <tr key={metric.key} className="border-t border-[#E8EFE0]" title={`${metric.hint} (${metric.direction})`}>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-[#164A32]">{metric.label}</span>
                          <span className="rounded-md bg-[#EDF4E5] px-1.5 py-0.5 text-[10px] font-semibold text-[#287A4A]">
                            {metric.direction}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#5F7061]">{metric.hint}</p>
                      </td>
                      {selectedRuns.map((run) => {
                        const targetMetrics =
                          metricSplit === 'final'
                            ? run.finalTestMetrics
                            : run.temporalValidationMetrics;
                        return (
                          <td key={run.runId} className="px-3 py-2 font-mono text-[#164A32]">
                            {metricText(targetMetrics, metric.key, metric.percent)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {loadedKey !== requestKey ? (
            <div className="flex min-h-40 items-center justify-center gap-3 text-sm text-[#5F7061]">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#287A4A] border-t-transparent" />
              Memuat prediksi {selectedRuns.length} model untuk {currentRegionName}...
            </div>
          ) : error ? (
            <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              {error}
            </p>
          ) : alignedRows.length === 0 ? (
            <p className="rounded-xl border border-[#D8E3CC] bg-white p-4 text-sm text-[#5F7061]">
              Tidak ada prediksi final test untuk {currentRegionName}.
            </p>
          ) : (
            <>
              {/* BAGIAN INTI: Grafik Aktual vs Prediksi (TIDAK DIUBAH) */}
              <section className="flex flex-col gap-4 rounded-2xl border border-[#D8E3CC] bg-[#FAF7F0] p-5 sm:p-6">
                <div className="flex items-center gap-2 border-b border-[#D8E3CC] pb-3">
                  <GitCompareArrows className="h-5 w-5 text-[#287A4A]" />
                  <div>
                    <h2 className="text-sm font-extrabold text-[#164A32]">Aktual vs Prediksi ({selectedRuns.length} Model)</h2>
                    <p className="text-xs text-[#5F7061]">
                      {alignedRows.length} periode observasi · {currentRegionName} · satuan ku/ha
                    </p>
                  </div>
                </div>
                <ModelPredictionChart
                  data={chartData}
                  unit="ku/ha"
                  series={predictionSeries}
                />
              </section>

              {/* BAGIAN INTI: Grafik Error Prediksi Bulanan (TIDAK DIUBAH) */}
              <section className="flex flex-col gap-4 rounded-2xl border border-[#D8E3CC] bg-[#FFFDF7] p-5">
                <div>
                  <h2 className="text-sm font-extrabold text-[#164A32]">Error Prediksi Bulanan ({selectedRuns.length} Model)</h2>
                  <p className="text-xs text-[#5F7061]">Selisih prediksi terhadap aktual dari API, dalam ku/ha.</p>
                </div>
                <ModelErrorChart
                  data={chartData}
                  series={errorSeries}
                />
              </section>

              {/* BAGIAN INTI: Tabel Prediksi Final Test 2025 (TIDAK DIUBAH) */}
              <section className="overflow-hidden rounded-2xl border border-[#D8E3CC] bg-white">
                <div className="border-b border-[#D8E3CC] p-4">
                  <h2 className="text-sm font-extrabold text-[#164A32]">Tabel Prediksi Final Test 2025</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className="bg-[#EDF4E5] text-[#164A32]">
                      <tr>
                        <th className="px-3 py-2.5">Bulan</th>
                        <th className="px-3 py-2.5">Aktual</th>
                        {selectedRuns.map((run, idx) => {
                          const vis = getModelVisual(run, idx);
                          return (
                            <React.Fragment key={run.runId}>
                              <th className="px-3 py-2.5">{vis.shortLabel}</th>
                              <th className="px-3 py-2.5 text-[#5F7061]">Error</th>
                            </React.Fragment>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {alignedRows.map((row) => (
                        <tr key={row.key} className="border-t border-[#E8EFE0]">
                          <td className="px-3 py-2 font-medium">{MONTHS[row.Bulan - 1]} {row.Tahun}</td>
                          <td className="px-3 py-2 font-semibold text-[#164A32]">{formatKuHa(row.Produktivitas)}</td>
                          {selectedRuns.map((run) => {
                            const entry = row.byRun[run.runId];
                            return (
                              <React.Fragment key={run.runId}>
                                <td className="px-3 py-2">{formatKuHa(entry?.prediction)}</td>
                                <td className="px-3 py-2 text-[#5F7061]">{formatKuHa(entry?.error)}</td>
                              </React.Fragment>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {/* Footer info teknis halus */}
          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#D4DFD2] pt-3 text-xs text-[#5B6F60]">
            <span>Wilayah aktif: {currentRegionName}</span>
            <span className="font-mono">Batch teknis: {selectedUploadBatchId || '—'}</span>
          </footer>
        </>
      )}
    </div>
  );
};
