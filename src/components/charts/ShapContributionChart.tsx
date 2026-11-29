import React from 'react';
import { Info } from 'lucide-react';
import { ShapAnalysisData } from '../../types';
import { getHumanFeatureInfo } from '../../utils/featureLabels';

interface ShapContributionChartProps {
  data: ShapAnalysisData;
}

export const ShapContributionChart: React.FC<ShapContributionChartProps> = ({ data }) => {
  const maxImportance = Math.max(...data.features.map((feature) => feature.importance), 0);

  if (!data.features.length) {
    return (
      <p className="text-sm text-[#5F7061]">
        Analisis SHAP tidak tersedia pada model ini.
      </p>
    );
  }

  const isRegionalScope = data.scope === 'rolling_origin_2025_oof';

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-3 rounded-xl border border-[#C5D8C7] bg-[#ECF3EC] p-4 text-sm text-[#1F3529]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#164A32]" />
        <p className="leading-relaxed">
          Makin panjang batang hijau dan makin besar persentasenya, makin besar pengaruh faktor
          tersebut dalam menggeser perkiraan hasil panen model (satuan{' '}
          <span className="font-semibold">ku/ha</span>, di mana{' '}
          <span className="font-semibold">10 ku/ha = 1 ton/ha</span>).
        </p>
      </div>

      {data.features.map((feature) => {
        const info = getHumanFeatureInfo(feature.name || feature.id);
        return (
          <div key={feature.id} className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <div className="flex flex-wrap items-baseline gap-2">
                <strong className="text-[#182B20]">{info.label}</strong>
                {info.label.toLowerCase() !== info.technical.toLowerCase() && (
                  <span className="text-xs text-[#4C6054]">({info.technical})</span>
                )}
              </div>
              <span className="font-bold text-[#164A32]">
                ±{feature.importance.toFixed(2)} ku/ha · {feature.importancePct.toFixed(1)}%
              </span>
            </div>
            <p className="text-[13px] text-[#3C5044]">{info.description}</p>
            <div className="h-3.5 w-full rounded-full bg-[#DCE7DC]">
              <div
                className="h-3.5 rounded-full bg-[#287A4A] transition-all duration-300"
                style={{
                  width: `${maxImportance > 0 ? (feature.importance / maxImportance) * 100 : 0}%`,
                }}
              />
            </div>
          </div>
        );
      })}
      <p className="border-t border-[#CDD9CC] pt-3.5 text-xs leading-relaxed text-[#4C6054]">
        {isRegionalScope
          ? `Merangkum besar kontribusi tiap variabel pada prediksi uji tahun 2025 di kabupaten terpilih (${data.modelName}).`
          : `Merangkum kontribusi rata-rata tiap variabel pada seluruh data Bali (${data.modelName}).`}{' '}
        Nilai ini menunjukkan besarnya pengaruh fitur dalam model, bukan hubungan sebab-akibat langsung.
      </p>
    </div>
  );
};
