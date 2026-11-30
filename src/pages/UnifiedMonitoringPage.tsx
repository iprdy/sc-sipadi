import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Award,
  BarChart2,
  CheckCircle2,
  CloudRain,
  FileCheck2,
  Info,
  LayoutDashboard,
  Lightbulb,
  Network,
  Sparkles,
  Sprout,
  ThermometerSun,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useFilter } from '../context/FilterContext';
import { useModelRun } from '../context/ModelRunContext';
import { apiService } from '../services/apiService';
import {
  AleFeatureData,
  InsightData,
  ModelPrediction,
  MonitoringData,
  RunAnalysis,
} from '../types';
import { MetricCard } from '../components/common/MetricCard';
import { InteractiveFieldMap } from '../components/common/InteractiveFieldMap';
import { ProductivityTrendChart } from '../components/charts/ProductivityTrendChart';
import {
  ModelChartPoint,
  ModelPredictionChart,
} from '../components/charts/ModelEvaluationCharts';
import { ShapContributionChart } from '../components/charts/ShapContributionChart';
import { AleResponseChart } from '../components/charts/AleResponseChart';

type UnifiedTab = 'overview' | 'trends' | 'xai';
type AnalysisScope = 'regional' | 'global';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const MONTH_LABELS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const TAB_OPTIONS: Array<{
  id: UnifiedTab;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'overview',
    label: 'Ringkasan, Peta & Insight AI',
    desc: 'KPI wilayah, peta satelit Bali & kesimpulan AI',
    icon: LayoutDashboard,
  },
  {
    id: 'trends',
    label: 'Tren & Evaluasi Prediksi',
    desc: 'Tren historis 2018–2025 & uji aktual vs prediksi',
    icon: TrendingUp,
  },
  {
    id: 'xai',
    label: 'Explainable AI (SHAP & ALE)',
    desc: 'Kontribusi fitur SHAP & kurva efek ALE',
    icon: Network,
  },
];

const parseTab = (value: string | null): UnifiedTab => {
  if (value === 'trends' || value === 'xai') return value;
  return 'overview';
};

const formatKuHa = (value: number | null) =>
  value === null ? '—' : `${value.toFixed(2)} ku/ha`;

const scopeLabel = (scope: string) => {
  switch (scope) {
    case 'rolling_origin_2025_oof':
      return 'Faktor Pengaruh Wilayah (Uji 2025)';
    case 'final_model_in_sample':
    case 'global_training_run':
      return 'Faktor Pengaruh Seluruh Bali';
    case 'final_model_by_region':
      return 'Kurva Efek Wilayah';
    case 'final_model_global':
      return 'Kurva Efek Seluruh Bali';
    default:
      return scope.replaceAll('_', ' ');
  }
};

const getDriverIcon = (featureName: string) => {
  const lower = featureName.toLowerCase();
  if (lower.includes('ndvi')) return <Sprout className="w-4 h-4 text-[#287A4A]" />;
  if (lower.includes('lst') || lower.includes('suhu')) {
    return <ThermometerSun className="w-4 h-4 text-[#D97706]" />;
  }
  return <CloudRain className="w-4 h-4 text-[#3B8DAD]" />;
};

const getCategoryBadgeStyle = (cat: InsightData['harvestCategory']) => {
  switch (cat) {
    case 'Optimal':
    case 'Tinggi':
      return 'bg-[#CFEF8A] text-[#14452F] border-[#A7DC54]';
    case 'Waspada':
      return 'bg-[#FEF3C7] text-[#92400E] border-[#FDE68A]';
    case 'Rendah':
      return 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA]';
    default:
      return 'bg-[#CFEF8A] text-[#14452F] border-[#A7DC54]';
  }
};

export const UnifiedMonitoringPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseTab(searchParams.get('tab'));

  const { selectedRegion, setSelectedRegion, selectedYear, setSelectedYear, currentRegionName } = useFilter();
  const {
    selectedRun,
    selectedRunId,
    selectedModelKey,
    loading: runsLoading,
    error: runsError,
  } = useModelRun();

  // Tab-scoped state & lazy loading caches
  const [monitoringData, setMonitoringData] = useState<MonitoringData | null>(null);
  const [monitoringLoadedKey, setMonitoringLoadedKey] = useState<string | null>(null);
  const [monitoringError, setMonitoringError] = useState<string | null>(null);

  const [insightData, setInsightData] = useState<InsightData | null>(null);
  const [insightLoadedKey, setInsightLoadedKey] = useState<string | null>(null);
  const [insightError, setInsightError] = useState<string | null>(null);

  const [predictions, setPredictions] = useState<ModelPrediction[]>([]);
  const [predLoadedKey, setPredLoadedKey] = useState<string | null>(null);
  const [predError, setPredError] = useState<string | null>(null);

  const [scope, setScope] = useState<AnalysisScope>('regional');
  const [activeAleFeature, setActiveAleFeature] =
    useState<AleFeatureData['featureKey']>('ndvi');
  const [analysisData, setAnalysisData] = useState<RunAnalysis | null>(null);
  const [analysisLoadedKey, setAnalysisLoadedKey] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const handleTabChange = (tab: UnifiedTab) => {
    setSearchParams({ tab }, { replace: true });
  };

  const monitoringKey = selectedRunId
    ? `${selectedRunId}|${selectedRegion}|${selectedYear}`
    : null;
  const insightKey = selectedRunId
    ? `${selectedRunId}|${selectedRegion}|${selectedYear}`
    : null;
  const predKey = selectedRunId ? `${selectedRunId}|${selectedRegion}` : null;
  const analysisKey = selectedRunId
    ? `${selectedRunId}|${scope}|${selectedRegion}|${selectedYear}`
    : null;

  // 1. Monitoring data (KPI cards + historical trend)
  useEffect(() => {
    let active = true;
    if (!selectedRunId || !monitoringKey || monitoringLoadedKey === monitoringKey) {
      return () => {
        active = false;
      };
    }

    apiService
      .getRunMonitoring(selectedRunId, selectedRegion, selectedYear)
      .then((res) => {
        if (active) {
          setMonitoringData(res);
          setMonitoringError(null);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setMonitoringData(null);
          setMonitoringError(
            reason instanceof Error ? reason.message : 'Data pemantauan gagal dimuat.',
          );
        }
      })
      .finally(() => {
        if (active) setMonitoringLoadedKey(monitoringKey);
      });

    return () => {
      active = false;
    };
  }, [selectedRunId, selectedRegion, selectedYear, monitoringKey, monitoringLoadedKey]);

  // 2. Insight & Bali Map data (lazy-loaded when Tab 1 Overview is active)
  useEffect(() => {
    let active = true;
    if (
      activeTab !== 'overview' ||
      !selectedRunId ||
      !insightKey ||
      insightLoadedKey === insightKey
    ) {
      return () => {
        active = false;
      };
    }

    apiService
      .getRunInsight(selectedRunId, selectedRegion, selectedYear)
      .then((res) => {
        if (active) {
          setInsightData(res);
          setInsightError(null);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setInsightData(null);
          setInsightError(
            reason instanceof Error ? reason.message : 'Gagal memuat insight & peta wilayah.',
          );
        }
      })
      .finally(() => {
        if (active) setInsightLoadedKey(insightKey);
      });

    return () => {
      active = false;
    };
  }, [activeTab, selectedRunId, selectedRegion, selectedYear, insightKey, insightLoadedKey]);

  // 3. Predictions 2025 (lazy-loaded only when Tab 2 Trends is opened)
  useEffect(() => {
    let active = true;
    if (
      activeTab !== 'trends' ||
      !selectedRunId ||
      !predKey ||
      predLoadedKey === predKey
    ) {
      return () => {
        active = false;
      };
    }

    apiService
      .getRunPredictions(selectedRunId, selectedRegion)
      .then((res) => {
        if (active) {
          setPredictions(res.predictions);
          setPredError(null);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setPredictions([]);
          setPredError(
            reason instanceof Error ? reason.message : 'Data prediksi model gagal dimuat.',
          );
        }
      })
      .finally(() => {
        if (active) setPredLoadedKey(predKey);
      });

    return () => {
      active = false;
    };
  }, [activeTab, selectedRunId, selectedRegion, predKey, predLoadedKey]);

  // 4. Explainable AI (SHAP & ALE) (lazy-loaded only when Tab 3 XAI is opened)
  useEffect(() => {
    let active = true;
    if (
      activeTab !== 'xai' ||
      !selectedRunId ||
      !analysisKey ||
      analysisLoadedKey === analysisKey
    ) {
      return () => {
        active = false;
      };
    }

    apiService
      .getRunAnalysis(
        selectedRunId,
        scope === 'regional' ? selectedRegion : undefined,
        selectedYear,
      )
      .then((res) => {
        if (active) {
          setAnalysisData(res);
          setAnalysisError(null);
        }
      })
      .catch((reason: unknown) => {
        if (active) {
          setAnalysisData(null);
          setAnalysisError(
            reason instanceof Error ? reason.message : 'Analisis SHAP & ALE gagal dimuat.',
          );
        }
      })
      .finally(() => {
        if (active) setAnalysisLoadedKey(analysisKey);
      });

    return () => {
      active = false;
    };
  }, [
    activeTab,
    selectedRunId,
    selectedRegion,
    selectedYear,
    scope,
    analysisKey,
    analysisLoadedKey,
  ]);

  const chartData = useMemo<ModelChartPoint[]>(() => {
    if (selectedYear !== 2025) return [];
    return predictions
      .filter((row) => row.Tahun === selectedYear)
      .sort((left, right) => left.Bulan - right.Bulan)
      .map((row) => ({
        period: `${MONTHS_SHORT[row.Bulan - 1]} ${row.Tahun}`,
        actual: row.Produktivitas,
        prediction: row.Prediksi,
      }));
  }, [predictions, selectedYear]);

  const trendStats = useMemo(() => {
    const valid = (monitoringData?.trend || []).filter(
      (item): item is { year: number; realisasi: number; estimasi?: number | null } =>
        typeof item.realisasi === 'number' && Number.isFinite(item.realisasi),
    );
    if (!valid.length) return null;
    const sorted = [...valid].sort((a, b) => b.realisasi - a.realisasi);
    const average = valid.reduce((acc, item) => acc + item.realisasi, 0) / valid.length;
    const selectedPoint = valid.find((item) => item.year === selectedYear);
    const deltaSelected =
      selectedPoint !== undefined ? selectedPoint.realisasi - average : null;
    return {
      peak: sorted[0],
      lowest: sorted[sorted.length - 1],
      average,
      deltaSelected,
    };
  }, [monitoringData, selectedYear]);

  const eval2025Stats = useMemo(() => {
    if (selectedYear !== 2025) return null;
    const rows = predictions
      .filter((row) => row.Tahun === 2025 && row.Produktivitas !== null)
      .sort((a, b) => a.Bulan - b.Bulan);
    if (!rows.length) return null;
    const absErrors = rows.map((row) => Math.abs(row.Error));
    const maeKuHa = absErrors.reduce((acc, v) => acc + v, 0) / rows.length;
    const sumActual = rows.reduce((acc, row) => acc + Math.abs(row.Produktivitas ?? 0), 0);
    const sumAbsErr = absErrors.reduce((acc, v) => acc + v, 0);
    const closenessPct = sumActual > 0 ? Math.max(0, 100 - (sumAbsErr / sumActual) * 100) : null;
    const bestRow = [...rows].sort((a, b) => Math.abs(a.Error) - Math.abs(b.Error))[0];
    return {
      maeKuHa,
      maeTonHa: maeKuHa / 10,
      closenessPct,
      bestRow,
    };
  }, [predictions, selectedYear]);

  // Top-level run availability guard
  if (!selectedRunId && runsLoading) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center gap-3">
        <span className="h-8 w-8 animate-spin rounded-full border-3 border-[#287A4A] border-t-transparent" />
        <span className="text-xs font-semibold text-[#5F7061]">
          Memuat daftar training run aktif...
        </span>
      </div>
    );
  }

  if (!selectedRun) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center gap-3 text-center">
        <AlertCircle className="h-8 w-8 text-amber-700" />
        <span className="max-w-2xl text-sm font-semibold text-[#5F7061]">
          {runsError || 'Pilih run yang tersedia untuk membuka halaman monitoring.'}
        </span>
      </div>
    );
  }

  const isMonitoringLoading = Boolean(monitoringKey && monitoringLoadedKey !== monitoringKey);
  const isInsightLoading = Boolean(
    activeTab === 'overview' && insightKey && insightLoadedKey !== insightKey,
  );
  const isPredLoading = Boolean(
    activeTab === 'trends' && predKey && predLoadedKey !== predKey,
  );
  const isAnalysisLoading = Boolean(
    activeTab === 'xai' && analysisKey && analysisLoadedKey !== analysisKey,
  );

  const MODEL_COLORS: Record<string, string> = {
    xgboost_baseline: '#287A4A',
    xgboost_tuned: '#C58B2A',
    random_forest: '#4C78A8',
    catboost: '#8E44AD',
    lightgbm: '#16A085',
    svr: '#D35400',
    lstm: '#2C3E50',
  };
  const predictionLabel = selectedRun.modelName || 'XGBoost Baseline';
  const predictionColor =
    (selectedModelKey && MODEL_COLORS[selectedModelKey]) || '#287A4A';

  // Derived values for Overview Tab
  const ranking = insightData?.regionalRanking || [];
  const activeRegionStat =
    ranking.find((r) => r.regionId === selectedRegion) || ranking[0];
  const topRegionStat = ranking[0];
  const avgYieldNum =
    activeRegionStat?.avgProductivityTonHa ?? insightData?.averages.productivityTonHa ?? null;
  const avgYieldDisplay = avgYieldNum != null ? avgYieldNum.toFixed(2) : '—';

  const monthly = insightData?.monthlyObservations || [];
  const validMonthly = monthly.filter(
    (m): m is typeof m & { productivity: number } => typeof m.productivity === 'number',
  );
  const sortedMonths = [...validMonthly].sort(
    (a, b) => b.productivity - a.productivity,
  );
  const bestMonth = sortedMonths[0];
  const lowestMonth = sortedMonths[sortedMonths.length - 1];

  const keyDrivers = insightData?.keyDrivers || [];
  const positiveDrivers = keyDrivers.filter((d) => d.direction === 'positive');
  const negativeDrivers = keyDrivers.filter((d) => d.direction === 'negative');

  return (
    <div className="flex animate-fade-in flex-col gap-6">
      {/* Page Header */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span className="h-3.5 w-3.5 rounded-full bg-[#164A32] ring-4 ring-[#C5D8C7]/60" />
          <h1 className="text-2xl font-extrabold tracking-tight text-[#164A32] sm:text-3xl">
            MONITORING
          </h1>
        </div>
        <p className="max-w-3xl text-sm leading-relaxed text-[#354A3E] sm:text-[15px]">
          Pemantauan kondisi agroklimat, ringkasan panen, peta wilayah Bali, tren historis, serta
          faktor penentu prediksi untuk wilayah <strong className="text-[#164A32]">{currentRegionName}</strong>{' '}
          tahun <strong className="text-[#164A32]">{selectedYear}</strong>.
        </p>
      </section>

      {/* 3-Tab Navigation Bar */}
      <nav
        aria-label="Sub-halaman Monitoring"
        className="grid grid-cols-1 gap-2 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-2 shadow-sm sm:grid-cols-3"
      >
        {TAB_OPTIONS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabChange(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-xl px-4 py-3 text-left transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#164A32] text-white shadow-sm'
                  : 'bg-[#EFF4EE] text-[#182B20] border border-[#D5E1D4] hover:border-[#A9CCA9] hover:bg-[#E1EFE2]'
              }`}
            >
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  isActive
                    ? 'bg-[#236345] text-[#D7F0BC]'
                    : 'bg-[#FAF8F2] border border-[#CDD9CC] text-[#164A32]'
                }`}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px] font-extrabold sm:text-sm">
                  {tab.label}
                </div>
                <div
                  className={`truncate text-xs ${
                    isActive ? 'text-[#D5E6D9]' : 'text-[#3C5044]'
                  }`}
                >
                  {tab.desc}
                </div>
              </div>
            </button>
          );
        })}
      </nav>

      {/* ============================================================
          TAB 1: RINGKASAN, PETA & INSIGHT AI
          ============================================================ */}
      {activeTab === 'overview' && (
        <div className="flex flex-col gap-6 animate-fade-in">
          {/* 4 KPI Metric Cards (Render immediately as monitoringData completes) */}
          {isMonitoringLoading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="h-36 animate-pulse rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-5"
                />
              ))}
            </div>
          ) : monitoringError || !monitoringData ? (
            <div className="flex items-center gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{monitoringError || 'Ringkasan KPI agroklimat belum tersedia.'}</span>
            </div>
          ) : (
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard
                title="Produktivitas Aktual"
                metric={monitoringData.productivity}
                variant="primary"
              />
              <MetricCard
                title="NDVI Kanopi"
                metric={monitoringData.ndvi}
                variant="ndvi"
              />
              <MetricCard
                title="LST (Suhu Permukaan)"
                metric={monitoringData.lst}
                variant="lst"
              />
              <MetricCard
                title="Curah Hujan"
                metric={monitoringData.rainfall}
                variant="rainfall"
              />
            </section>
          )}

          {/* Insight RAG AI & Interactive Leaflet GeoJSON Map */}
          {isInsightLoading ? (
            <div className="flex min-h-[340px] flex-col items-center justify-center gap-3 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-6">
              <span className="h-8 w-8 animate-spin rounded-full border-3 border-[#164A32] border-t-transparent" />
              <span className="text-sm font-semibold text-[#3C5044]">
                Menyiapkan ringkasan AI &amp; peta wilayah Bali untuk {currentRegionName}...
              </span>
            </div>
          ) : insightError || !insightData ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-900">
              <AlertCircle className="h-7 w-7 text-amber-700" />
              <span>{insightError || 'Insight wilayah belum tersedia untuk data ini.'}</span>
            </div>
          ) : (
            <>
              {/* Top Executive Synthesis Row: Main Summary Card + Key Drivers */}
              <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Main Summary Card (7 cols) - Full Rich Deep Forest Green Highlight */}
                <div className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-[#236345] bg-gradient-to-br from-[#164A32] via-[#195338] to-[#1E6242] p-6 text-white shadow-md sm:p-7 lg:col-span-7">
                  <div className="pointer-events-none absolute right-0 top-0 h-52 w-52 translate-x-8 -translate-y-8 rounded-full bg-[#55A85F]/20 blur-3xl" />

                  <div className="relative z-10 flex flex-col gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#D7F0BC]">
                        <Award className="h-4 w-4 text-[#CFEF8A]" />
                        Ringkasan Kondisi Panen · {currentRegionName} ({selectedYear})
                      </span>
                      <span
                        className={`rounded-full border px-3 py-1 text-xs font-extrabold ${getCategoryBadgeStyle(
                          insightData.harvestCategory,
                        )}`}
                      >
                        Status: {insightData.harvestCategory}
                      </span>
                    </div>

                    {activeRegionStat && (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded-lg border border-white/25 bg-white/12 px-3 py-1 font-bold text-[#CFEF8A]">
                          Peringkat #{activeRegionStat.rank} dari {ranking.length || 9} Wilayah Bali
                        </span>
                      </div>
                    )}

                    <p className="text-[15px] font-medium leading-relaxed text-white sm:text-base">
                      {insightData.headlineSummary}
                    </p>

                    <div className="rounded-xl border border-white/20 bg-white/12 p-4 text-sm leading-relaxed text-[#EAF6EC] backdrop-blur-xs">
                      {insightData.harvestCategoryNote}
                    </div>
                  </div>

                  <div className="relative z-10 mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/20 pt-4 text-xs sm:text-[13px]">
                    <span className="text-[#D5E6D9]">
                      Ingin melihat faktor penentu di balik perkiraan ini?
                    </span>
                    <button
                      type="button"
                      onClick={() => handleTabChange('xai')}
                      className="cursor-pointer rounded-xl bg-[#CFEF8A] px-4 py-2 text-xs font-extrabold text-[#133A27] transition-colors hover:bg-[#e1f7b0]"
                    >
                      Buka Tab Analisis AI (SHAP &amp; ALE)
                    </button>
                  </div>
                </div>

                {/* Key Determinants List (5 cols) */}
                <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-5 shadow-sm sm:p-6 lg:col-span-5">
                  <div className="flex flex-col gap-3.5">
                    <div className="flex items-center justify-between border-b border-[#DCE5DC] pb-3">
                      <div className="flex items-center gap-2 text-xs">
                        <Lightbulb className="h-4 w-4 text-[#287A4A]" />
                        <h4 className="font-extrabold uppercase tracking-wider text-[#164A32]">
                          Faktor Utama Penentu Panen
                        </h4>
                      </div>
                      <span className="rounded-md bg-[#ECF3EC] border border-[#C5D8C7] px-2.5 py-0.5 text-xs font-bold text-[#164A32]">
                        {keyDrivers.length} Indikator
                      </span>
                    </div>

                    <div className="flex flex-col gap-2.5">
                      {keyDrivers.map((driver, idx) => {
                        const isPositive = driver.direction === 'positive';
                        return (
                          <div
                            key={idx}
                            className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                              isPositive
                                ? 'border-[#C5D8C7] bg-[#ECF3EC]'
                                : 'border-[#DFC797] bg-[#F5EBD6]'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#CDD9CC] bg-[#FAF8F2]">
                                {getDriverIcon(driver.feature)}
                              </div>
                              <div className="flex min-w-0 flex-col">
                                <span className="text-[11px] font-bold uppercase tracking-wide text-[#3C5044]">
                                  {driver.title}
                                </span>
                                <strong className="truncate text-sm text-[#182B20]">
                                  {driver.feature}
                                </strong>
                              </div>
                            </div>

                            <span
                              className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                                isPositive
                                  ? 'border border-[#A9CCA9] bg-white/85 text-[#164A32]'
                                  : 'border border-[#D9C08C] bg-white/85 text-[#854D0E]'
                              }`}
                            >
                              {isPositive ? (
                                <TrendingUp className="h-3.5 w-3.5" />
                              ) : (
                                <TrendingDown className="h-3.5 w-3.5" />
                              )}
                              {driver.impact.split(' ').slice(0, 2).join(' ')}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#C5D8C7] bg-[#ECF3EC] p-3.5 text-xs leading-relaxed text-[#1F3529]">
                    Kotak hijau (<strong>+</strong>) berarti kondisi alam sedang mendukung hasil
                    panen, sedangkan kotak pasir hangat (<strong>-</strong>) berarti faktor tersebut
                    perlu perhatian ekstra.
                  </div>
                </div>
              </section>

              {/* 4 Pillars Comprehensive Conclusion Card */}
              <section className="flex flex-col gap-5 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-5 shadow-sm sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE5DC] pb-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#A9CCA9] bg-[#E1EFE2] text-[#164A32]">
                      <FileCheck2 className="h-5 w-5 text-[#164A32]" />
                    </div>
                    <div>
                      <h3 className="text-base font-extrabold tracking-tight text-[#182B20]">
                        KESIMPULAN SECARA KESELURUHAN
                      </h3>
                      <p className="text-xs sm:text-[13px] text-[#3C5044]">
                        Gambaran kondisi pertanian padi dan saran praktis untuk wilayah{' '}
                        {currentRegionName} tahun {selectedYear}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                  {/* Pillar 1 */}
                  <div className="flex flex-col gap-2.5 rounded-xl border border-[#C5D8C7] bg-[#ECF3EC] p-5 transition-colors hover:border-[#A9CCA9]">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#C5D8C7] bg-[#FAF8F2] text-[#164A32]">
                        <Award className="h-4 w-4" />
                      </div>
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#164A32]">
                        Kondisi Hasil Panen
                      </h4>
                    </div>
                    <p className="text-sm leading-relaxed text-[#1F3529]">
                      {insightData.conclusion?.evaluasiPanen ? (
                        insightData.conclusion.evaluasiPanen
                      ) : (
                        <>
                          Secara umum hasil panen di {currentRegionName} masuk kategori{' '}
                          <strong className="text-[#182B20]">
                            {insightData.harvestCategory}
                          </strong>{' '}
                          dengan rata-rata{' '}
                          <strong className="text-[#182B20]">{avgYieldDisplay} ton/ha</strong>
                          {activeRegionStat ? ` (peringkat #${activeRegionStat.rank} di Bali)` : ''}.
                          {topRegionStat &&
                            activeRegionStat &&
                            topRegionStat.regionId !== activeRegionStat.regionId &&
                            topRegionStat.avgProductivityTonHa != null && (
                              <>
                                {' '}
                                Wilayah tertinggi tahun {selectedYear} adalah{' '}
                                <strong className="text-[#182B20]">
                                  {topRegionStat.name}
                                </strong>{' '}
                                ({topRegionStat.avgProductivityTonHa.toFixed(2)} ton/ha).
                              </>
                            )}
                        </>
                      )}
                    </p>
                  </div>

                  {/* Pillar 2 */}
                  <div className="flex flex-col gap-2.5 rounded-xl border border-[#C5D8C7] bg-[#ECF3EC] p-5 transition-colors hover:border-[#A9CCA9]">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#C5D8C7] bg-[#FAF8F2] text-[#164A32]">
                        <Sprout className="h-4 w-4" />
                      </div>
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#164A32]">
                        Tanaman &amp; Cuaca
                      </h4>
                    </div>
                    <p className="text-sm leading-relaxed text-[#1F3529]">
                      {insightData.conclusion?.kondisiBiofisik ? (
                        insightData.conclusion.kondisiBiofisik
                      ) : (
                        <>
                          {positiveDrivers.length > 0 ? (
                            <>
                              Pertumbuhan padi ditopang baik oleh{' '}
                              <strong className="text-[#182B20]">
                                {positiveDrivers
                                  .map((d) => d.feature.split('(')[0].trim())
                                  .join(' dan ')}
                              </strong>
                              .
                            </>
                          ) : (
                            <>
                              Kondisi lingkungan sedang mengalami tekanan cuaca di sebagian wilayah
                              pengamatan.
                            </>
                          )}{' '}
                          {negativeDrivers.length > 0
                            ? `Faktor yang sedikit menahan hasil berasal dari ${negativeDrivers
                                .map((d) => d.feature.split('(')[0].trim())
                                .join(' dan ')}.`
                            : 'Tidak ada faktor cuaca ekstrem yang menghambat fase pengisian bulir padi.'}
                        </>
                      )}
                    </p>
                  </div>

                  {/* Pillar 3 */}
                  <div className="flex flex-col gap-2.5 rounded-xl border border-[#C5D8C7] bg-[#ECF3EC] p-5 transition-colors hover:border-[#A9CCA9]">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#C5D8C7] bg-[#FAF8F2] text-[#164A32]">
                        <Sparkles className="h-4 w-4" />
                      </div>
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#164A32]">
                        Cara Sistem Menilai
                      </h4>
                    </div>
                    <p className="text-sm leading-relaxed text-[#1F3529]">
                      {insightData.conclusion?.validasiXai ? (
                        insightData.conclusion.validasiXai
                      ) : (
                        <>
                          Angka perkiraan tidak dibuat secara acak—sistem membandingkan tingkat
                          kehijauan daun padi, suhu permukaan lahan, serta curah hujan{' '}
                          {currentRegionName} tahun {selectedYear} terhadap pola panen historis di
                          seluruh Bali.
                        </>
                      )}
                    </p>
                  </div>

                  {/* Pillar 4 */}
                  <div className="flex flex-col gap-2.5 rounded-xl border border-[#C5D8C7] bg-[#ECF3EC] p-5 transition-colors hover:border-[#A9CCA9]">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#C5D8C7] bg-[#FAF8F2] text-[#164A32]">
                        <CheckCircle2 className="h-4 w-4" />
                      </div>
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#164A32]">
                        Saran di Lapangan
                      </h4>
                    </div>
                    <p className="text-sm leading-relaxed text-[#1F3529]">
                      {insightData.conclusion?.aksiLapangan ? (
                        insightData.conclusion.aksiLapangan
                      ) : bestMonth && lowestMonth && bestMonth.month !== lowestMonth.month ? (
                        <>
                          Hasil terbaik tercatat pada bulan{' '}
                          <strong className="text-[#182B20]">
                            {MONTH_LABELS[(bestMonth.month - 1) % 12]}
                          </strong>{' '}
                          ({bestMonth.productivity.toFixed(2)} ton/ha), sedangkan fase terendah
                          pada bulan{' '}
                          <strong className="text-[#182B20]">
                            {MONTH_LABELS[(lowestMonth.month - 1) % 12]}
                          </strong>{' '}
                          ({lowestMonth.productivity.toFixed(2)} ton/ha) yang perlu prioritas
                          pengairan &amp; pemupukan.
                        </>
                      ) : (
                        <>
                          Pertahankan jadwal pengairan teratur dan pemupukan berimbang selama masa
                          pengisian bulir agar hasil panen tetap optimal.
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {/* Quick Tab Switchers */}
                <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#DCE5DC] pt-4 text-xs">
                  <button
                    type="button"
                    onClick={() => handleTabChange('trends')}
                    className="cursor-pointer rounded-xl bg-[#164A32] px-4 py-2.5 font-bold text-white transition-colors hover:bg-[#287A4A]"
                  >
                    Lihat Tren &amp; Evaluasi Prediksi
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTabChange('xai')}
                    className="cursor-pointer rounded-xl border border-[#C8D6C7] bg-[#EFF4EE] px-4 py-2.5 font-semibold text-[#164A32] transition-colors hover:bg-[#E1EFE2]"
                  >
                    Lihat Detail SHAP &amp; ALE
                  </button>
                </div>
              </section>

              {/* Interactive Satellite + 9 Bali Regencies GeoJSON Map (Below Summary & Conclusion) */}
              <section className="flex flex-col gap-3">
                <InteractiveFieldMap
                  selectedRegion={selectedRegion}
                  regionName={currentRegionName}
                  selectedYear={selectedYear}
                  regionalRanking={ranking}
                  monthlyObservations={monthly}
                  onSelectRegion={setSelectedRegion}
                  compactPanel
                />
              </section>
            </>
          )}
        </div>
      )}

      {/* ============================================================
          TAB 2: TREN & EVALUASI PREDIKSI
          ============================================================ */}
      {activeTab === 'trends' && (
        <div className="flex flex-col gap-6 animate-fade-in">
          {/* Historical Trend Section */}
          <section className="flex flex-col gap-4 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE5DC] pb-3.5">
              <div>
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#164A32]">
                  Trend Produktivitas Aktual 2018–2025 · {currentRegionName}
                </h2>
                <p className="mt-0.5 text-[13px] text-[#3C5044]">
                  Perkembangan rata-rata hasil panen tahunan dari data aktual ({currentRegionName}) · satuan ton/ha.
                </p>
              </div>
              <span className="rounded-full border border-[#A9CCA9] bg-[#E1EFE2] px-3 py-1 text-xs font-bold text-[#123A27]">
                Sorotan: {selectedYear}
              </span>
            </div>

            {isMonitoringLoading ? (
              <div className="flex min-h-[260px] items-center justify-center">
                <span className="h-7 w-7 animate-spin rounded-full border-3 border-[#164A32] border-t-transparent" />
              </div>
            ) : monitoringError || !monitoringData ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                {monitoringError || 'Data tren historis belum tersedia.'}
              </p>
            ) : (
              <>
                {trendStats && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-[#A9CCA9] bg-[#E1EFE2] p-4">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#123A27]">
                        Puncak Panen ({trendStats.peak.year})
                      </span>
                      <div className="mt-1.5 flex items-baseline gap-1.5">
                        <strong className="text-2xl font-black text-[#123A27]">
                          {trendStats.peak.realisasi.toFixed(2)}
                        </strong>
                        <span className="text-xs font-semibold text-[#284836]">ton/ha</span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#D9C08C] bg-[#F5EBD6] p-4">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#5E3F0E]">
                        Titik Terendah ({trendStats.lowest.year})
                      </span>
                      <div className="mt-1.5 flex items-baseline gap-1.5">
                        <strong className="text-2xl font-black text-[#5E3F0E]">
                          {trendStats.lowest.realisasi.toFixed(2)}
                        </strong>
                        <span className="text-xs font-semibold text-[#6B4F1F]">ton/ha</span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#A7CADB] bg-[#E1EEF4] p-4">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#144359]">
                        Rata-rata Historis 8 Tahun
                      </span>
                      <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                        <strong className="text-2xl font-black text-[#144359]">
                          {trendStats.average.toFixed(2)}
                        </strong>
                        <span className="text-xs font-semibold text-[#235269]">ton/ha</span>
                        {trendStats.deltaSelected !== null && (
                          <span
                            className={`rounded-md border px-2 py-0.5 text-xs font-bold ${
                              trendStats.deltaSelected >= 0
                                ? 'border-[#A9CCA9] bg-white/85 text-[#164A32]'
                                : 'border-[#D9C08C] bg-white/85 text-[#854D0E]'
                            }`}
                          >
                            {selectedYear}: {trendStats.deltaSelected >= 0 ? '+' : ''}
                            {trendStats.deltaSelected.toFixed(2)} t/ha
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                <p className="rounded-xl border border-[#C5D8C7] bg-[#ECF3EC] px-4 py-3 text-[13px] leading-relaxed text-[#1F3529]">
                  Area hijau menunjukkan rata-rata panen per tahun, garis oranye menandakan
                  rata-rata jangka panjang, dan titik hijau muda menyorot tahun yang sedang
                  dipilih di filter atas ({selectedYear}).
                </p>

                <div className="rounded-xl border border-[#CDD9CC] bg-white/95 p-3 sm:p-4">
                  <ProductivityTrendChart
                    data={monitoringData.trend}
                    selectedYear={selectedYear}
                    averageYield={trendStats?.average ?? null}
                  />
                </div>
              </>
            )}
          </section>

          {/* Actual vs Prediction 2025 Section */}
          <section className="flex flex-col gap-4 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE5DC] pb-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#A9CCA9] bg-[#E1EFE2] text-[#164A32]">
                  <TrendingUp className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#164A32]">
                    AKTUAL VS PREDIKSI · {currentRegionName} · {selectedYear}
                  </h2>
                  <span className="text-[13px] text-[#3C5044]">
                    Menguji seberapa akurat prediksi bulanan {selectedRun.modelName} terhadap panen nyata 2025
                  </span>
                </div>
              </div>
              <span className="text-xs font-bold text-[#3C5044]">
                Satuan: ku/ha (1 ton/ha = 10 ku/ha)
              </span>
            </div>

            {selectedYear !== 2025 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D9C08C] bg-[#F5EBD6] p-4 text-sm text-[#5E3F0E]">
                <p>
                  Evaluasi aktual vs prediksi tersedia untuk periode uji{' '}
                  <strong>Januari–Desember 2025</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedYear(2025)}
                  className="cursor-pointer rounded-xl bg-[#164A32] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#287A4A]"
                >
                  Beralih ke Tahun 2025
                </button>
              </div>
            ) : isPredLoading ? (
              <div className="flex min-h-[240px] flex-col items-center justify-center gap-2">
                <span className="h-7 w-7 animate-spin rounded-full border-3 border-[#164A32] border-t-transparent" />
                <span className="text-sm font-semibold text-[#3C5044]">
                  Memuat hasil evaluasi prediksi 2025...
                </span>
              </div>
            ) : predError ? (
              <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                {predError}
              </p>
            ) : chartData.length === 0 ? (
              <p className="rounded-xl border border-[#C5D8C7] bg-[#ECF3EC] p-4 text-sm text-[#1F3529]">
                Belum ada hasil evaluasi uji 2025 untuk {currentRegionName}.
              </p>
            ) : (
              <>
                {eval2025Stats && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-[#D9C08C] bg-[#F5EBD6] p-4">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#5E3F0E]">
                        Rata-rata Selisih ({currentRegionName})
                      </span>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <strong className="text-2xl font-black text-[#5E3F0E]">
                          ±{eval2025Stats.maeTonHa.toFixed(2)}
                        </strong>
                        <span className="text-xs font-semibold text-[#6B4F1F]">
                          ton/ha ({eval2025Stats.maeKuHa.toFixed(2)} ku/ha)
                        </span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#A9CCA9] bg-[#E1EFE2] p-4">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#123A27]">
                        Tingkat Kedekatan Prediksi
                      </span>
                      <div className="mt-1.5 flex items-baseline gap-1.5">
                        <strong className="text-2xl font-black text-[#123A27]">
                          {eval2025Stats.closenessPct !== null
                            ? `${eval2025Stats.closenessPct.toFixed(1)}%`
                            : '—'}
                        </strong>
                        <span className="text-xs font-semibold text-[#284836]">mendekati aktual</span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#A7CADB] bg-[#E1EEF4] p-4">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#144359]">
                        Bulan Paling Akurat
                      </span>
                      <div className="mt-1.5 flex items-baseline gap-2">
                        <strong className="text-2xl font-black text-[#144359]">
                          {MONTH_LABELS[(eval2025Stats.bestRow.Bulan - 1) % 12]}
                        </strong>
                        <span className="text-xs font-semibold text-[#235269]">
                          selisih {Math.abs(eval2025Stats.bestRow.Error).toFixed(2)} ku/ha
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <p className="rounded-xl border border-[#C5D8C7] bg-[#ECF3EC] px-4 py-3 text-[13px] leading-relaxed text-[#1F3529]">
                  Garis hijau pekat menunjukkan <strong>hasil panen aktual</strong> di lapangan,
                  sedangkan garis warna model menunjukkan <strong>prediksi</strong>. Makin berhimpit
                  kedua garis tersebut, makin akurat prediksinya. Error bertanda{' '}
                  <strong>(+)</strong> berarti prediksi sedikit di atas aktual; <strong>(-)</strong>{' '}
                  berarti sedikit di bawah.
                </p>

                <div className="flex items-center gap-4 text-xs text-[#3C5044]">
                  <span className="font-semibold text-[#182B20]">
                    Model aktif: {predictionLabel}
                  </span>
                  <span>Observasi: {chartData.length} bulan</span>
                </div>
                <div className="rounded-xl border border-[#CDD9CC] bg-white/95 p-3 sm:p-4">
                  <ModelPredictionChart
                    data={chartData}
                    unit="ku/ha"
                    series={[
                      {
                        key: 'prediction',
                        name: `${predictionLabel} · Prediksi`,
                        color: predictionColor,
                      },
                    ]}
                  />
                </div>
                <div className="overflow-x-auto rounded-xl border border-[#CDD9CC] bg-white">
                  <table className="w-full min-w-[680px] text-left text-[13px]">
                    <thead className="bg-[#E1EFE2] text-[#123A27]">
                      <tr>
                        <th className="px-3.5 py-3">Bulan</th>
                        <th className="px-3.5 py-3">Aktual</th>
                        <th className="px-3.5 py-3">{predictionLabel}</th>
                        <th className="px-3.5 py-3">Selisih (Error)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {predictions
                        .filter((row) => row.Tahun === 2025)
                        .sort((left, right) => left.Bulan - right.Bulan)
                        .map((row) => {
                          const absErr = Math.abs(row.Error);
                          const errClass =
                            absErr <= 2
                              ? 'bg-[#E1EFE2] text-[#123A27] border-[#A9CCA9]'
                              : absErr <= 4
                                ? 'bg-[#F5EBD6] text-[#5E3F0E] border-[#D9C08C]'
                                : 'bg-[#FDECE8] text-[#991B1B] border-[#F2C2BA]';
                          return (
                            <tr
                              key={`${row.Kabupaten}-${row.Tahun}-${row.Bulan}-${row.Origin}`}
                              className="border-t border-[#E6ECE6] hover:bg-[#F7F9F7]"
                            >
                              <td className="px-3.5 py-2.5 font-semibold text-[#182B20]">
                                {MONTH_LABELS[(row.Bulan - 1) % 12]} {row.Tahun}
                              </td>
                              <td className="px-3.5 py-2.5 text-[#354A3E]">
                                {formatKuHa(row.Produktivitas)}{' '}
                                {row.Produktivitas !== null && (
                                  <span className="text-xs text-[#4C6054]">
                                    ({(row.Produktivitas / 10).toFixed(2)} t/ha)
                                  </span>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5 font-semibold text-[#182B20]">
                                {formatKuHa(row.Prediksi)}{' '}
                                <span className="text-xs font-normal text-[#4C6054]">
                                  ({(row.Prediksi / 10).toFixed(2)} t/ha)
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5">
                                <span
                                  className={`inline-block rounded-lg border px-2.5 py-0.5 text-xs font-bold ${errClass}`}
                                >
                                  {row.Error >= 0 ? `+${row.Error.toFixed(2)}` : row.Error.toFixed(2)} ku/ha
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          {/* Run Scope Summary */}
          {monitoringData && (
            <section className="rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-5 shadow-sm">
              <h2 className="mb-1.5 flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#164A32]">
                <BarChart2 className="h-4 w-4 text-[#287A4A]" />
                Ringkasan Data
              </h2>
              <p className="text-sm text-[#3C5044]">
                {monitoringData.count} observasi bulanan pada {currentRegionName} tahun{' '}
                {monitoringData.year} menggunakan model{' '}
                <strong className="text-[#182B20]">{selectedRun.modelName}</strong>.
              </p>
            </section>
          )}
        </div>
      )}

      {/* ============================================================
          TAB 3: EXPLAINABLE AI (SHAP & ALE)
          ============================================================ */}
      {activeTab === 'xai' && (
        <div className="flex flex-col gap-6 animate-fade-in">
          {/* Scope Switcher */}
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-5 shadow-sm">
            <div className="max-w-2xl">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#164A32]">
                Cakupan Analisis AI
              </p>
              <p className="mt-1.5 text-sm leading-relaxed text-[#354A3E]">
                Model SIPADI mempelajari pola gabungan seluruh Bali, sehingga kedua cakupan ini
                saling melengkapi: <strong>Khusus {currentRegionName}</strong> menunjukkan faktor
                dominan di wilayah terpilih, sedangkan <strong>Seluruh Provinsi Bali</strong>{' '}
                memakai seluruh 777 data historis provinsi agar kurva respons biologis ALE lebih
                stabil.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {(['regional', 'global'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setScope(value)}
                  className={`cursor-pointer rounded-xl px-4 py-2.5 text-xs font-bold transition-colors ${
                    scope === value
                      ? 'bg-[#164A32] text-white shadow-xs'
                      : 'border border-[#C8D6C7] bg-[#EFF4EE] text-[#182B20] hover:border-[#287A4A] hover:bg-[#E1EFE2]'
                  }`}
                >
                  {value === 'regional' ? `Khusus ${currentRegionName}` : 'Seluruh Provinsi Bali'}
                </button>
              ))}
            </div>
          </section>

          {isAnalysisLoading ? (
            <div className="flex min-h-[340px] flex-col items-center justify-center gap-3 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2]">
              <span className="h-8 w-8 animate-spin rounded-full border-3 border-[#164A32] border-t-transparent" />
              <span className="text-sm font-semibold text-[#3C5044]">
                Memuat analisis SHAP &amp; ALE...
              </span>
            </div>
          ) : analysisError || !analysisData ? (
            <div className="flex min-h-[300px] flex-col items-center justify-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-900">
              <AlertCircle className="h-7 w-7 text-amber-700" />
              <span>{analysisError || 'Analisis SHAP & ALE belum tersedia untuk model ini.'}</span>
            </div>
          ) : (
            <>
              <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-4 shadow-sm sm:px-5">
                <p className="text-sm text-[#354A3E]">
                  Menampilkan faktor pengaruh model{' '}
                  <strong className="text-[#182B20]">{analysisData.modelName}</strong> untuk{' '}
                  <strong className="text-[#182B20]">
                    {scope === 'regional' ? currentRegionName : 'seluruh Provinsi Bali'}
                  </strong>
                  .
                </p>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full border border-[#A9CCA9] bg-[#E1EFE2] px-3 py-1 font-semibold text-[#123A27]">
                    {scopeLabel(analysisData.featureImportanceScope)}
                  </span>
                  <span className="rounded-full border border-[#A7CADB] bg-[#E1EEF4] px-3 py-1 font-semibold text-[#144359]">
                    {scopeLabel(analysisData.aleScope)}
                  </span>
                </div>
              </section>

              {/* SHAP Chart */}
              <section className="flex flex-col gap-5 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-5 shadow-sm sm:p-6">
                <div className="flex items-center gap-2.5 border-b border-[#DCE5DC] pb-3.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#A9CCA9] bg-[#E1EFE2] text-[#164A32]">
                    <Network className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#164A32]">
                      Kontribusi fitur SHAP
                    </h2>
                    <span className="text-xs text-[#3C5044]">
                      {scopeLabel(analysisData.featureImportanceScope)}
                    </span>
                  </div>
                </div>
                <ShapContributionChart
                  data={{
                    runId: analysisData.runId,
                    modelName: analysisData.modelName,
                    modelKey: analysisData.modelKey,
                    scope: analysisData.featureImportanceScope,
                    validationScheme: analysisData.validationScheme,
                    features: analysisData.features,
                  }}
                />
              </section>

              {/* ALE Curves */}
              <section className="flex flex-col gap-5 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-5 shadow-sm sm:p-6">
                <div className="flex items-center gap-2.5 border-b border-[#DCE5DC] pb-3.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#A9CCA9] bg-[#E1EFE2] text-[#164A32]">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#164A32]">
                      Kurva Accumulated Local Effects (ALE)
                    </h2>
                    <span className="text-xs text-[#3C5044]">
                      {scopeLabel(analysisData.aleScope)}
                    </span>
                  </div>
                </div>
                <AleResponseChart
                  data={analysisData.ale}
                  activeFeature={activeAleFeature}
                  onSelectFeature={setActiveAleFeature}
                />
              </section>
            </>
          )}
        </div>
      )}

      {/* Subtle Technical Footer (No disclosure triangle or inline arrow) */}
      <footer className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#C8D6C7] pt-4 text-xs text-[#3C5044]">
        <div className="flex flex-wrap items-center gap-2">
          <Info className="h-3.5 w-3.5 shrink-0 text-[#287A4A]" />
          <span>
            Model aktif: <strong className="text-[#182B20]">{selectedRun.modelName}</strong>
          </span>
          <span className="text-[#B5C4B7]">·</span>
          <span>Run ID: <span className="font-mono">{selectedRun.runId}</span></span>
        </div>
        {insightData?.aiMeta && (
          <div>
            Sumber Ringkasan:{' '}
            <strong className="text-[#182B20]">{insightData.aiMeta.generatedBy}</strong> (
            {insightData.aiMeta.cached ? 'Cache DB' : 'Baru'})
          </div>
        )}
      </footer>
    </div>
  );
};
