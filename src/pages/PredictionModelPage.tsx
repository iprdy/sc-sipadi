import React, { useState } from 'react';
import { AlertCircle, Cpu, Play, Sparkles } from 'lucide-react';
import { useFilter } from '../context/FilterContext';
import { useModelRun } from '../context/ModelRunContext';
import { apiService } from '../services/apiService';
import { PredictionInputPayload, PredictionResult } from '../types';
import { getHumanFeatureInfo } from '../utils/featureLabels';

const MONTH_OPTIONS = [
  { value: 1, label: 'Januari' },
  { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mei' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Desember' },
];

export const PredictionModelPage: React.FC = () => {
  const { currentRegionName, selectedRegion } = useFilter();
  const {
    selectedRun,
    selectedRunId,
    loading: runsLoading,
    error: runsError,
  } = useModelRun();
  const [year, setYear] = useState<number | ''>(2025);
  const [month, setMonth] = useState<number | ''>(6);
  const [ndvi, setNdvi] = useState<number | ''>('');
  const [lst, setLst] = useState<number | ''>('');
  const [rainfall, setRainfall] = useState<number | ''>('');
  const [isInferencing, setIsInferencing] = useState(false);
  const [result, setResult] = useState<PredictionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    <div className="flex flex-col gap-6 animate-fade-in">
      <section>
        <div className="flex items-center gap-3">
          <span className="w-3.5 h-3.5 rounded-full bg-[#287A4A] ring-4 ring-[#C8DDAF]/50" />
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#164A32]">
            PREDIKSI PRODUKTIVITAS MODEL B
          </h1>
          <span className="ml-auto hidden rounded-full border border-[#C8DDAF] bg-[#EDF4E5] px-3 py-1 text-xs font-bold text-[#287A4A] sm:inline">
            Model: {selectedRun?.modelName || 'belum tersedia'}
          </span>
        </div>
        <p className="mt-2 max-w-3xl text-sm text-[#5F7061]">
          Prediksi memakai run terpilih. Fitur lag menggunakan Produktivitas aktual dari tiga bulan kalender sebelumnya pada run dan kabupaten yang sama.
        </p>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleRunInference}
          className="flex flex-col gap-5 rounded-2xl border border-[#D8E3CC] bg-[#FFFDF7] p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D8E3CC] pb-3">
            <div>
              <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#164A32]">
                Parameter prediksi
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
              <details className="mt-4 text-[11px] text-[#5F7061]">
                <summary className="cursor-pointer font-semibold text-[#164A32]">
                  Info teknis model
                </summary>
                <p className="mt-1 font-mono">
                  Run ID: {result.runId} · Model Key: {result.modelKey || '—'}
                </p>
              </details>
            </>
          ) : (
            <p className="text-center text-sm text-[#5F7061]">
              {runsError || 'Hasil akan tampil setelah prediksi berhasil.'} Jika data target pada salah satu dari tiga bulan sebelumnya tidak tersedia, API menolak prediksi tanpa membuat nilai lag.
            </p>
          )}
        </div>
      </section>
    </div>
  );
};
