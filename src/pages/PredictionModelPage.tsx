import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarRange,
  Cpu,
  Play,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useFilter } from '../context/FilterContext';
import { useModelRun } from '../context/ModelRunContext';
import { apiService } from '../services/apiService';
import {
  ForecastResponse,
  PredictionInputPayload,
  PredictionResult,
} from '../types';
import { getHumanFeatureInfo } from '../utils/featureLabels';

type PredictionSubTab = 'forecast' | 'manual';

const MONTH_OPTIONS = [
  { value: 1, label: 'Januari', short: 'Jan' },
  { value: 2, label: 'Februari', short: 'Feb' },
  { value: 3, label: 'Maret', short: 'Mar' },
  { value: 4, label: 'April', short: 'Apr' },
  { value: 5, label: 'Mei', short: 'Mei' },
  { value: 6, label: 'Juni', short: 'Jun' },
  { value: 7, label: 'Juli', short: 'Jul' },
  { value: 8, label: 'Agustus', short: 'Agu' },
  { value: 9, label: 'September', short: 'Sep' },
  { value: 10, label: 'Oktober', short: 'Okt' },
  { value: 11, label: 'November', short: 'Nov' },
  { value: 12, label: 'Desember', short: 'Des' },
];

export const PredictionModelPage: React.FC = () => {
  const { currentRegionName, selectedRegion } = useFilter();
  const {
    selectedRun,
    selectedRunId,
    loading: runsLoading,
    error: runsError,
  } = useModelRun();

  const [activeTab, setActiveTab] = useState<PredictionSubTab>('forecast');

  // State untuk Tab Forecasting 2026
  const [forecastData, setForecastData] = useState<ForecastResponse | null>(null);
  const [forecastLoading, setForecastLoading] = useState(false);
  const [forecastError, setForecastError] = useState<string | null>(null);

  // State untuk Tab Simulasi Manual (What-If)
  const [year, setYear] = useState<number | ''>(2025);
  const [month, setMonth] = useState<number | ''>(6);
  const [ndvi, setNdvi] = useState<number | ''>('');
  const [lst, setLst] = useState<number | ''>('');
  const [rainfall, setRainfall] = useState<number | ''>('');
  const [isInferencing, setIsInferencing] = useState(false);
  const [result, setResult] = useState<PredictionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeTab !== 'forecast' || !selectedRunId) return;
    let active = true;
    setForecastLoading(true);
    setForecastError(null);

    apiService
      .getForecast(selectedRegion, selectedRunId)
      .then((data) => {
        if (active) setForecastData(data);
      })
      .catch((reason: unknown) => {
        if (active) {
          setForecastData(null);
          setForecastError(
            reason instanceof Error
              ? reason.message
              : 'Ramalan produktivitas gagal dimuat.',
          );
        }
      })
      .finally(() => {
        if (active) setForecastLoading(false);
      });

    return () => {
      active = false;
    };
  }, [activeTab, selectedRegion, selectedRunId]);

  const forecastChartData = useMemo(() => {
    const rows = forecastData?.monthlyForecasts || [];
    return rows.map((row) => ({
      period: MONTH_OPTIONS[row.month - 1]?.short || row.bulanTarget,
      fullMonth: MONTH_OPTIONS[row.month - 1]?.label || row.bulanTarget,
      predTonHa: row.predTonHa,
      predKuHa: row.predKuHa,
      actualPrevTonHa: row.actualPrevYearTonHa,
      lower80TonHa: row.lower80TonHa,
      upper80TonHa: row.upper80TonHa,
      bandRange: [row.lower80TonHa, row.upper80TonHa] as [number, number],
      horizonUsed: row.horizonUsed,
    }));
  }, [forecastData]);

  const bestAndLowMonth = useMemo(() => {
    const rows = forecastData?.monthlyForecasts || [];
    if (rows.length === 0) return null;
    const sorted = [...rows].sort((a, b) => b.predTonHa - a.predTonHa);
    return { best: sorted[0], low: sorted[sorted.length - 1] };
  }, [forecastData]);

  const handleFillSample = () => {
    setYear(2025);
    setMonth(6);
    setNdvi(0.66);
    setLst(30.5);
    setRainfall(165);
    setError(null);
  };

  const handleRunInference = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setResult(null);

    if (year === '' || month === '' || ndvi === '' || lst === '' || rainfall === '') {
      setError('Tahun, bulan, NDVI, LST, dan Rainfall harus diisi.');
      return;
    }
    if (!selectedRunId) {
      setError(runsError || 'Pilih training run yang tersedia sebelum membuat prediksi.');
      return;
    }

    setIsInferencing(true);
    const payload: PredictionInputPayload = {
      regionId: selectedRegion,
      year,
      month,
      ndvi,
      lst,
      rainfall,
    };

    try {
      setResult(await apiService.predictYield(payload, selectedRunId));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Prediksi tidak dapat diproses.');
    } finally {
      setIsInferencing(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 pb-8 animate-fade-in">
      {/* Header Halaman */}
      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="h-3.5 w-3.5 rounded-full bg-[#164A32] ring-4 ring-[#C5D8C7]/60" />
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#164A32]">
            PREDIKSI &amp; FORECASTING PANEN
          </h1>
          <span className="ml-auto hidden rounded-full border border-[#C8D6C7] bg-[#ECF3EC] px-3.5 py-1 text-xs font-bold text-[#164A32] sm:inline">
            {activeTab === 'forecast'
              ? 'XGBoost Direct Multi-Horizon (2026)'
              : `Model Simulasi: ${selectedRun?.modelName || 'belum tersedia'}`}
          </span>
        </div>
        <p className="max-w-3xl text-sm sm:text-[15px] leading-relaxed text-[#354A3E]">
          Lihat proyeksi otomatis hasil panen 12 bulan ke depan untuk wilayah{' '}
          <strong className="text-[#164A32]">{currentRegionName}</strong> atau lakukan simulasi skenario kondisi cuaca secara manual.
        </p>
      </section>

      {/* Switch Sub-Tab */}
      <nav
        aria-label="Mode Prediksi"
        className="grid grid-cols-1 gap-2 rounded-2xl border border-[#CDD9CC] bg-[#FAF8F2] p-2 shadow-xs sm:grid-cols-2"
      >
        <button
          type="button"
          onClick={() => setActiveTab('forecast')}
          className={`flex items-center gap-3 rounded-xl px-4 py-3 text-left transition-all cursor-pointer ${
            activeTab === 'forecast'
              ? 'bg-[#164A32] text-white shadow-sm'
              : 'border border-[#D5E1D4] bg-[#EFF4EE] text-[#182B20] hover:bg-[#E1EFE2]'
          }`}
        >
          <CalendarRange className="h-5 w-5 shrink-0" />
          <div>
            <p className="text-sm font-extrabold">Forecasting 2026 (Otomatis 12 Bulan)</p>
            <p className={`text-xs ${activeTab === 'forecast' ? 'text-[#D7E9DC]' : 'text-[#4C6253]'}`}>
              Proyeksi Jan–Des 2026 tanpa perlu input cuaca manual
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('manual')}
          className={`flex items-center gap-3 rounded-xl px-4 py-3 text-left transition-all cursor-pointer ${
            activeTab === 'manual'
              ? 'bg-[#164A32] text-white shadow-sm'
              : 'border border-[#D5E1D4] bg-[#EFF4EE] text-[#182B20] hover:bg-[#E1EFE2]'
          }`}
        >
          <SlidersHorizontal className="h-5 w-5 shrink-0" />
          <div>
            <p className="text-sm font-extrabold">Simulasi Manual (What-If)</p>
            <p className={`text-xs ${activeTab === 'manual' ? 'text-[#D7E9DC]' : 'text-[#4C6253]'}`}>
              Uji perkiraan 1 bulan dengan mengubah angka NDVI, suhu &amp; hujan
            </p>
          </div>
        </button>
      </nav>

      {activeTab === 'forecast' ? (
        forecastLoading ? (
          <div className="flex min-h-[380px] flex-col items-center justify-center gap-3 rounded-2xl border border-[#C8D6C7] bg-[#FAF8F2] p-8 text-center">
            <span className="h-9 w-9 animate-spin rounded-full border-3 border-[#164A32] border-t-transparent" />
            <p className="text-[15px] font-bold text-[#164A32]">
              Menyiapkan Proyeksi Forecasting 2026 untuk {currentRegionName}...
            </p>
            <p className="max-w-md text-xs sm:text-sm text-[#4C6253]">
              Pada pemanggilan pertama, sistem melatih 12 model horizon XGBoost (h=1 hingga h=12 bulan) lalu menyimpannya ke cache agar akses berikutnya instan.
            </p>
          </div>
        ) : forecastError ? (
          <div className="flex items-start gap-3 rounded-2xl border border-[#E5B8B8] bg-[#FDF1F1] p-5 text-sm text-[#7D2424]">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div>
              <p className="font-bold">Forecasting belum dapat ditampilkan</p>
              <p className="mt-1">{forecastError}</p>
            </div>
          </div>
        ) : forecastData ? (
          <>
            {/* Kartu Ringkasan Hijau Penuh */}
            {forecastData.selectedSummary && (
              <section className="rounded-2xl bg-[#164A32] p-6 text-white shadow-md">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[#D8EEB8]">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-5 w-5 shrink-0" />
                    <span className="text-xs font-bold uppercase tracking-wider">
                      Ringkasan Proyeksi Panen {forecastData.forecastYear} · {forecastData.selectedSummary.kabupaten}
                    </span>
                  </div>
                  <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-white">
                    Dasar data terakhir: {forecastData.originPeriod}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="rounded-xl bg-white/10 p-4">
                    <p className="text-xs text-[#D7E9DC]">Rata-rata Proyeksi {forecastData.forecastYear}</p>
                    <p className="mt-1 text-3xl font-black text-white">
                      {forecastData.selectedSummary.avgForecastTonHa.toFixed(2)}{' '}
                      <span className="text-base font-semibold">ton/ha</span>
                    </p>
                    <p className="mt-0.5 text-xs text-[#E3F5C8]">
                      Setara {forecastData.selectedSummary.avgForecastKuHa.toFixed(2)} ku/ha
                    </p>
                  </div>

                  <div className="rounded-xl bg-white/10 p-4">
                    <p className="text-xs text-[#D7E9DC]">
                      Perbandingan vs Aktual {forecastData.previousYear}
                    </p>
                    <p className="mt-1 text-3xl font-black text-white">
                      {forecastData.selectedSummary.diffPctVsPrevYear !== null
                        ? `${forecastData.selectedSummary.diffPctVsPrevYear >= 0 ? '+' : ''}${forecastData.selectedSummary.diffPctVsPrevYear.toFixed(2)}%`
                        : '—'}
                    </p>
                    <p className="mt-0.5 text-xs text-[#E3F5C8]">
                      Rata-rata {forecastData.previousYear}:{' '}
                      {forecastData.selectedSummary.avgActualPrevYearTonHa !== null
                        ? `${forecastData.selectedSummary.avgActualPrevYearTonHa.toFixed(2)} ton/ha`
                        : '—'}
                    </p>
                  </div>

                  {bestAndLowMonth && (
                    <div className="rounded-xl bg-white/10 p-4">
                      <p className="text-xs text-[#D7E9DC]">Rentang Musiman {forecastData.forecastYear}</p>
                      <p className="mt-1.5 text-sm font-bold text-white">
                        Puncak:{' '}
                        <span className="text-[#E3F5C8]">
                          {MONTH_OPTIONS[bestAndLowMonth.best.month - 1]?.label} ({bestAndLowMonth.best.predTonHa.toFixed(2)} ton/ha)
                        </span>
                      </p>
                      <p className="mt-1 text-sm font-bold text-white">
                        Terendah:{' '}
                        <span className="text-[#F5EBD6]">
                          {MONTH_OPTIONS[bestAndLowMonth.low.month - 1]?.label} ({bestAndLowMonth.low.predTonHa.toFixed(2)} ton/ha)
                        </span>
                      </p>
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Grafik Proyeksi Bulanan 2026 + Rentang 80% */}
            <section className="rounded-2xl border border-[#C8D6C7] bg-[#FAF8F2] p-5 sm:p-6">
              <div className="mb-4 border-b border-[#DDE5DC] pb-3">
                <h2 className="text-[15px] sm:text-base font-extrabold text-[#164A32]">
                  Proyeksi Bulanan {forecastData.forecastYear} vs Aktual {forecastData.previousYear} ({forecastData.regionName})
                </h2>
                <p className="mt-1 text-[13px] text-[#4C6253]">
                  Garis hijau tua menunjukkan angka perkiraan utama setiap bulan, sedangkan pita hijau lembut menunjukkan rentang kewajaran 80% berdasarkan galat historis tiap horizon.
                </p>
              </div>

              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={forecastChartData} margin={{ top: 12, right: 20, left: 4, bottom: 4 }}>
                    <CartesianGrid stroke="#E2EAE2" />
                    <XAxis dataKey="period" stroke="#4C6253" fontSize={12} />
                    <YAxis stroke="#4C6253" fontSize={12} unit=" t/ha" domain={['auto', 'auto']} />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || !payload.length) return null;
                        const row = payload[0].payload as (typeof forecastChartData)[number];
                        return (
                          <div className="rounded-xl border border-[#C8D6C7] bg-white p-3.5 text-xs shadow-md">
                            <p className="mb-2 text-sm font-extrabold text-[#164A32]">
                              {row.fullMonth} {forecastData.forecastYear} (Horizon h={row.horizonUsed})
                            </p>
                            <div className="flex flex-col gap-1 text-[13px]">
                              <p className="text-[#164A32]">
                                Perkiraan Utama:{' '}
                                <strong>{row.predTonHa.toFixed(2)} ton/ha</strong> ({row.predKuHa.toFixed(2)} ku/ha)
                              </p>
                              <p className="text-[#3E5545]">
                                Rentang 80%:{' '}
                                <strong>
                                  {row.lower80TonHa.toFixed(2)} – {row.upper80TonHa.toFixed(2)} ton/ha
                                </strong>
                              </p>
                              {row.actualPrevTonHa !== null && (
                                <p className="text-[#5F7061]">
                                  Aktual {forecastData.previousYear}:{' '}
                                  <strong>{row.actualPrevTonHa.toFixed(2)} ton/ha</strong>
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Legend />
                    <Area
                      type="monotone"
                      dataKey="bandRange"
                      name="Rentang Kewajaran 80%"
                      stroke="none"
                      fill="#BCE0C2"
                      fillOpacity={0.5}
                    />
                    <Line
                      type="monotone"
                      dataKey="actualPrevTonHa"
                      name={`Aktual ${forecastData.previousYear}`}
                      stroke="#7D8E82"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="predTonHa"
                      name={`Forecast ${forecastData.forecastYear}`}
                      stroke="#164A32"
                      strokeWidth={3}
                      dot={{ r: 4, fill: '#164A32' }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </section>

            {/* Tabel Ramalan Bulanan Jan-Des 2026 */}
            <section className="overflow-hidden rounded-2xl border border-[#C8D6C7] bg-white shadow-xs">
              <div className="border-b border-[#DDE5DC] bg-[#FAF8F2] px-5 py-4">
                <h2 className="text-[15px] font-extrabold text-[#164A32]">
                  Rincian Proyeksi Bulanan {forecastData.forecastYear} — {forecastData.regionName}
                </h2>
                <p className="mt-0.5 text-[13px] text-[#4C6253]">
                  Seluruh angka menggunakan model langsung per horizon dari bulan asal {forecastData.originPeriod} (1 ton/ha = 10 ku/ha).
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-[13px]">
                  <thead className="bg-[#ECF3EC] text-[#164A32]">
                    <tr>
                      <th className="px-4 py-3">Bulan Target</th>
                      <th className="px-4 py-3">Proyeksi (ton/ha)</th>
                      <th className="px-4 py-3">Proyeksi (ku/ha)</th>
                      <th className="px-4 py-3">Rentang 80% (ton/ha)</th>
                      <th className="px-4 py-3">Aktual {forecastData.previousYear}</th>
                      <th className="px-4 py-3">Horizon</th>
                    </tr>
                  </thead>
                  <tbody>
                    {forecastData.monthlyForecasts.map((item) => (
                      <tr key={item.bulanTarget} className="border-t border-[#E6EEE5] hover:bg-[#FAF8F2]">
                        <td className="px-4 py-2.5 font-bold text-[#164A32]">
                          {MONTH_OPTIONS[item.month - 1]?.label || item.bulanTarget} {item.year}
                        </td>
                        <td className="px-4 py-2.5 font-extrabold text-[#164A32]">
                          {item.predTonHa.toFixed(2)} ton/ha
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[#354A3E]">
                          {item.predKuHa.toFixed(2)} ku/ha
                        </td>
                        <td className="px-4 py-2.5 text-[#3E5545]">
                          {item.lower80TonHa.toFixed(2)} – {item.upper80TonHa.toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-[#4C6253]">
                          {item.actualPrevYearTonHa !== null
                            ? `${item.actualPrevYearTonHa.toFixed(2)} ton/ha`
                            : '—'}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-[#4C6253]">
                          h={item.horizonUsed} ({item.originUsed})
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Ringkasan 9 Wilayah Bali */}
            <section className="overflow-hidden rounded-2xl border border-[#C8D6C7] bg-white shadow-xs">
              <div className="border-b border-[#DDE5DC] bg-[#FAF8F2] px-5 py-4">
                <h2 className="text-[15px] font-extrabold text-[#164A32]">
                  Perbandingan Proyeksi {forecastData.forecastYear} di 9 Kabupaten/Kota Bali
                </h2>
                <p className="mt-0.5 text-[13px] text-[#4C6253]">
                  Diurutkan dari rata-rata proyeksi tertinggi ke terendah tahun {forecastData.forecastYear}.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-[13px]">
                  <thead className="bg-[#ECF3EC] text-[#164A32]">
                    <tr>
                      <th className="px-4 py-3">Kabupaten / Kota</th>
                      <th className="px-4 py-3">Rata-rata {forecastData.forecastYear}</th>
                      <th className="px-4 py-3">Minimum – Maksimum</th>
                      <th className="px-4 py-3">Aktual {forecastData.previousYear}</th>
                      <th className="px-4 py-3">Perubahan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {forecastData.regionalSummary.map((reg) => {
                      const isCurrent = reg.regionId === selectedRegion;
                      return (
                        <tr
                          key={reg.kabupaten}
                          className={`border-t border-[#E6EEE5] ${
                            isCurrent ? 'bg-[#ECF3EC]/70 font-semibold' : 'hover:bg-[#FAF8F2]'
                          }`}
                        >
                          <td className="px-4 py-2.5 font-bold text-[#164A32]">
                            {reg.kabupaten}
                            {isCurrent && (
                              <span className="ml-2 rounded-full bg-[#164A32] px-2 py-0.5 text-[11px] font-semibold text-white">
                                Terpilih
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-extrabold text-[#164A32]">
                            {reg.avgForecastTonHa.toFixed(2)} ton/ha ({reg.avgForecastKuHa.toFixed(2)} ku/ha)
                          </td>
                          <td className="px-4 py-2.5 text-[#3E5545]">
                            {(reg.minForecastKuHa / 10).toFixed(2)} – {(reg.maxForecastKuHa / 10).toFixed(2)} ton/ha
                          </td>
                          <td className="px-4 py-2.5 text-[#4C6253]">
                            {reg.avgActualPrevYearTonHa !== null
                              ? `${reg.avgActualPrevYearTonHa.toFixed(2)} ton/ha`
                              : '—'}
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-[#164A32]">
                            {reg.diffPctVsPrevYear !== null
                              ? `${reg.diffPctVsPrevYear >= 0 ? '+' : ''}${reg.diffPctVsPrevYear.toFixed(2)}%`
                              : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Catatan Metodologis & Footer */}
            <footer className="rounded-2xl border border-[#D4DFD2] bg-[#FAF8F2] p-4 text-[13px] leading-relaxed text-[#425849]">
              <p>
                <strong className="text-[#164A32]">Catatan Metodologi Forecasting:</strong> Ramalan memakai 12 model XGBoost terpisah (masing-masing untuk 1 hingga 12 bulan ke depan dari {forecastData.originPeriod}), tanpa memerlukan data cuaca masa depan. Semakin jauh bulannya (h=6 sampai h=12), tingkat ketidakpastian makin melebar sehingga sebaiknya dibaca sebagai gambaran pola musiman.
              </p>
            </footer>
          </>
        ) : null
      ) : (
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleRunInference}
            className="flex flex-col gap-5 rounded-2xl border border-[#D8E3CC] bg-[#FFFDF7] p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8E3CC] pb-3">
              <div>
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#164A32]">
                  Parameter simulasi manual
                </h2>
                <p className="mt-1 text-xs text-[#5F7061]">
                  Wilayah: <strong className="text-[#164A32]">{currentRegionName}</strong> · Model:{' '}
                  <strong className="text-[#164A32]">{selectedRun?.modelName || 'belum dipilih'}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={handleFillSample}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#C8DDAF] bg-[#EDF4E5] px-3 py-1.5 text-[11px] font-bold text-[#164A32] transition-colors hover:bg-[#DCEFD2]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#287A4A]" />
                Isi Contoh Nilai Normal
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-xs font-bold text-[#164A32]">
                Tahun
                <input
                  type="number"
                  min={1900}
                  max={2200}
                  placeholder="Contoh: 2025"
                  value={year}
                  onChange={(event) => setYear(event.target.value === '' ? '' : Number(event.target.value))}
                  className="rounded-xl border border-[#D8E3CC] bg-white px-3 py-2"
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-bold text-[#164A32]">
                Bulan
                <select
                  value={month}
                  onChange={(event) => setMonth(event.target.value === '' ? '' : Number(event.target.value))}
                  className="rounded-xl border border-[#D8E3CC] bg-white px-3 py-2"
                  required
                >
                  <option value="" disabled>Pilih bulan</option>
                  {MONTH_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="flex flex-col gap-1 text-xs font-bold text-[#164A32]">
              Kehijauan Kanopi (NDVI){ndvi !== '' ? `: ${ndvi.toFixed(2)}` : ''}
              <input
                type="number"
                min={-1}
                max={1}
                step={0.01}
                placeholder="Contoh: 0.66"
                value={ndvi}
                onChange={(event) => setNdvi(event.target.value === '' ? '' : Number(event.target.value))}
                className="rounded-xl border border-[#D8E3CC] bg-white px-3 py-2"
                required
              />
              <span className="text-[11px] font-normal text-[#5F7061]">
                Rentang umum sawah Bali: 0,40–0,85 (zona sehat/optimal: 0,58–0,72).
              </span>
            </label>
            <label className="flex flex-col gap-1 text-xs font-bold text-[#164A32]">
              Suhu Permukaan Tanah / LST (°C)
              <input
                type="number"
                step={0.1}
                placeholder="Contoh: 30.5"
                value={lst}
                onChange={(event) => setLst(event.target.value === '' ? '' : Number(event.target.value))}
                className="rounded-xl border border-[#D8E3CC] bg-white px-3 py-2"
                required
              />
              <span className="text-[11px] font-normal text-[#5F7061]">
                Rentang umum: 25–38 °C (suhu ideal: 29–32 °C; &gt;32 °C berisiko stres panas).
              </span>
            </label>
            <label className="flex flex-col gap-1 text-xs font-bold text-[#164A32]">
              Curah Hujan Bulanan (mm/bulan)
              <input
                type="number"
                min={0}
                step={0.1}
                placeholder="Contoh: 165"
                value={rainfall}
                onChange={(event) => setRainfall(event.target.value === '' ? '' : Number(event.target.value))}
                className="rounded-xl border border-[#D8E3CC] bg-white px-3 py-2"
                required
              />
              <span className="text-[11px] font-normal text-[#5F7061]">
                Rentang umum bulanan: 10–400 mm (suplai seimbang: 125–210 mm/bulan).
              </span>
            </label>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isInferencing || runsLoading || !selectedRunId}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#287A4A] py-3 text-xs font-extrabold text-white hover:bg-[#164A32] disabled:opacity-60"
            >
              {isInferencing ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
              ) : (
                <Play className="h-4 w-4 fill-white" />
              )}
              Prediksi dengan model tersimpan
            </button>
          </form>

          <div className="flex min-h-[360px] flex-col justify-center rounded-2xl border border-[#D8E3CC] bg-[#FAF7F0] p-6">
            {result ? (
              <>
                <div className="flex items-center gap-2 text-sm font-bold text-[#164A32]">
                  <Cpu className="h-5 w-5 text-[#287A4A]" />
                  Estimasi dari {result.modelName}
                </div>
                <p className="mt-5 text-4xl font-black text-[#164A32]">
                  {result.predictedYieldTonHa.toFixed(2)}
                  <span className="ml-2 text-base font-semibold">ton/ha</span>
                </p>
                <p className="mt-1 text-sm text-[#5F7061]">
                  Setara {result.predictedYieldKuHa.toFixed(2)} ku/ha ·{' '}
                  {MONTH_OPTIONS.find((m) => m.value === month)?.label || `Bulan ${month}`} {year}
                </p>
                <div className="mt-5 border-t border-[#D8E3CC] pt-4 text-xs text-[#5F7061]">
                  <span className="font-bold text-[#164A32]">Variabel yang digunakan model:</span>
                  <ul className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {Object.entries(result.features).map(([name, value]) => {
                      const info = getHumanFeatureInfo(name);
                      return (
                        <li key={name} className="rounded-lg bg-white px-2.5 py-1.5 border border-[#E2EAD8]">
                          <span className="text-[#5F7061]">{info.label}: </span>
                          <strong className="text-[#164A32]">
                            {typeof value === 'number' ? value.toFixed(3) : value}
                          </strong>
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <footer className="mt-4 border-t border-[#DDE5DC] pt-3 text-xs text-[#5F7061]">
                  <p className="font-mono">
                    Run ID: {result.runId} · Model Key: {result.modelKey || '—'}
                  </p>
                </footer>
              </>
            ) : (
              <p className="text-center text-sm text-[#5F7061]">
                {runsError || 'Hasil akan tampil setelah prediksi berhasil.'} Jika data target pada salah satu dari tiga bulan sebelumnya tidak tersedia, API menolak prediksi tanpa membuat nilai lag.
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
