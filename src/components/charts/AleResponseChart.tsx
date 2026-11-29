import React from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
} from 'recharts';
import { AleFeatureData } from '../../types';
import { Info, Sparkles } from 'lucide-react';
import { getHumanFeatureInfo } from '../../utils/featureLabels';

interface AleResponseChartProps {
  data: AleFeatureData[];
  activeFeature: AleFeatureData['featureKey'];
  onSelectFeature: (feature: AleFeatureData['featureKey']) => void;
}

export const AleResponseChart: React.FC<AleResponseChartProps> = ({
  data,
  activeFeature,
  onSelectFeature,
}) => {
  const activeData = data.find((item) => item.featureKey === activeFeature) || data[0];

  if (!activeData) {
    return <p className="text-sm text-[#5F7061]">Kurva ALE tidak tersedia untuk cakupan ini.</p>;
  }

  const activeInfo = getHumanFeatureInfo(activeData.featureKey || activeData.featureTitle);

  return (
    <div className="flex flex-col gap-5">
      {/* Feature Selector Tabs */}
      <div className="flex items-center gap-2 border-b border-[#CDD9CC] pb-3.5 flex-wrap">
        {data.map((feature) => {
          const isActive = activeData.featureKey === feature.featureKey;
          const info = getHumanFeatureInfo(feature.featureKey || feature.featureTitle);
          return (
            <button
              key={feature.featureKey}
              type="button"
              onClick={() => onSelectFeature(feature.featureKey)}
              className={`px-4 py-2 rounded-xl text-[13px] font-bold transition-all cursor-pointer ${
                isActive
                  ? 'bg-[#164A32] text-white shadow-sm'
                  : 'bg-[#EFF4EE] text-[#182B20] hover:bg-[#E1EFE2] border border-[#C8D6C7]'
              }`}
            >
              {info.label}
            </button>
          );
        })}
      </div>

      {/* Chart Canvas */}
      <div className="bg-white p-5 rounded-2xl border border-[#CDD9CC] flex flex-col gap-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h4 className="font-extrabold text-[#182B20] text-base">{activeInfo.label}</h4>
            <span className="text-[13px] text-[#3C5044]">{activeInfo.description}</span>
          </div>
          {activeData.currentObservedValue !== null && (
            <div className="flex items-center gap-2 bg-[#E1EFE2] border border-[#A9CCA9] px-3 py-1.5 rounded-lg text-xs">
              <Sparkles className="w-3.5 h-3.5 text-[#164A32]" />
              <span className="text-[#123A27] font-semibold">
                Nilai observasi: {activeData.currentObservedValue} {activeData.unit}
              </span>
            </div>
          )}
        </div>

        <p className="rounded-xl border border-[#C5D8C7] bg-[#ECF3EC] px-4 py-3 text-[13px] leading-relaxed text-[#1F3529]">
          Garis horizontal <strong>0 ku/ha</strong> adalah rata-rata dasar model. Kurva di{' '}
          <strong>atas 0</strong> artinya nilai tersebut cenderung <strong>menaikkan</strong>{' '}
          estimasi panen, sedangkan di <strong>bawah 0</strong> cenderung{' '}
          <strong>menahan/menurunkan</strong> estimasi (10 ku/ha = 1 ton/ha).
        </p>

        <div className="w-full h-72 sm:h-80">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={activeData.dataPoints} margin={{ top: 20, right: 30, left: 0, bottom: 10 }}>
              <CartesianGrid stroke="#E2EAE2" />
              <XAxis
                dataKey="featureValue"
                stroke="#5F7061"
                fontSize={12}
                tickLine={false}
                axisLine={{ stroke: '#D8E3CC' }}
                unit={` ${activeData.unit}`}
              />
              <YAxis
                stroke="#5F7061"
                fontSize={12}
                tickLine={false}
                axisLine={{ stroke: '#D8E3CC' }}
                unit=" ku/ha"
              />
              <ReferenceLine y={0} stroke="#164A32" strokeWidth={1.5} />
              <Tooltip
                content={({ active, payload }) => {
                  if (active && payload && payload.length) {
                    const pt = payload[0].payload;
                    const effect = Number(pt.aleEffect);
                    const effectTon = effect / 10;
                    return (
                      <div className="bg-[#FFFDF7] p-3 rounded-xl border border-[#D8E3CC] shadow-md text-xs font-sans">
                        <p className="font-bold text-[#164A32] mb-1">
                          Nilai {activeInfo.label}: {pt.featureValue} {activeData.unit}
                        </p>
                        <p className={`font-semibold ${effect >= 0 ? 'text-[#287A4A]' : 'text-[#C96F5F]'}`}>
                          Dampak ke estimasi: {effect >= 0 ? `+${effect.toFixed(2)}` : effect.toFixed(2)} ku/ha (
                          {effectTon >= 0 ? `+${effectTon.toFixed(2)}` : effectTon.toFixed(2)} ton/ha)
                        </p>
                      </div>
                    );
                  }
                  return null;
                }}
              />
              <Line
                type="monotone"
                dataKey="aleEffect"
                name="Efek ALE"
                stroke="#287A4A"
                strokeWidth={3}
                dot={{ r: 4, fill: '#287A4A', stroke: '#FFFDF7', strokeWidth: 2 }}
                activeDot={{ r: 7, fill: '#164A32' }}
              />
              <Legend />
            </LineChart>
          </ResponsiveContainer>
        </div>

        {/* Dynamic Interpretation Box */}
        <div className="p-4 rounded-xl bg-[#ECF3EC] border border-[#C5D8C7] flex items-start gap-3 text-[13px] leading-relaxed">
          <Info className="w-4 h-4 text-[#164A32] shrink-0 mt-0.5" />
          <div className="flex flex-col gap-1">
            <strong className="text-[#123726]">Analisis Perilaku Model (Accumulated Local Effects):</strong>
            <p className="text-[#1F3529]">{activeData.summaryText}</p>
          </div>
        </div>
      </div>
    </div>
  );
};
