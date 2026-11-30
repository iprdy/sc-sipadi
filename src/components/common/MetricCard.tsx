import React from 'react';
import { AgroklimatMetric } from '../../types';

interface MetricCardProps {
  title: string;
  metric: AgroklimatMetric;
  variant: 'primary' | 'ndvi' | 'lst' | 'rainfall';
}

function getSecondaryMeta(
  variant: 'ndvi' | 'lst' | 'rainfall',
  value: number | null,
): { badge: string; badgeClass: string; formatted: string; explanation: string } {
  if (variant === 'ndvi') {
    let badge = '—';
    let badgeClass = 'bg-white text-[#164A32] border-[#BBD2BD]';
    if (value !== null) {
      if (value < 0.58) {
        badge = 'Rendah';
        badgeClass = 'bg-[#FEF3C7] text-[#854D0E] border-[#F6D57A]';
      } else if (value <= 0.72) {
        badge = 'Optimal';
        badgeClass = 'bg-white text-[#164A32] border-[#BBD2BD]';
      } else {
        badge = 'Rimbun';
        badgeClass = 'bg-white text-[#164A32] border-[#BBD2BD]';
      }
    }
    return {
      badge,
      badgeClass,
      formatted: value === null ? '—' : value.toFixed(3),
      explanation: 'Skala 0–1 (kehijauan daun); rentang 0,58–0,72 menandakan kanopi sehat.',
    };
  }

  if (variant === 'lst') {
    let badge = '—';
    let badgeClass = 'bg-white text-[#164A32] border-[#BBD2BD]';
    if (value !== null) {
      if (value < 29) {
        badge = 'Sejuk';
        badgeClass = 'bg-white text-[#164A32] border-[#BBD2BD]';
      } else if (value <= 32) {
        badge = 'Ideal';
        badgeClass = 'bg-white text-[#164A32] border-[#BBD2BD]';
      } else {
        badge = 'Waspada Panas';
        badgeClass = 'bg-[#FEF3C7] text-[#854D0E] border-[#F6D57A]';
      }
    }
    return {
      badge,
      badgeClass,
      formatted: value === null ? '—' : value.toFixed(1),
      explanation: 'Suhu permukaan lahan; di atas 32°C berpotensi memicu stres panas.',
    };
  }

  let badge = '—';
  let badgeClass = 'bg-white text-[#164A32] border-[#BBD2BD]';
  if (value !== null) {
    if (value < 125) {
      badge = 'Rendah';
      badgeClass = 'bg-[#FEF3C7] text-[#854D0E] border-[#F6D57A]';
    } else if (value <= 210) {
      badge = 'Seimbang';
      badgeClass = 'bg-white text-[#164A32] border-[#BBD2BD]';
    } else {
      badge = 'Tinggi';
      badgeClass = 'bg-[#FEF3C7] text-[#854D0E] border-[#F6D57A]';
    }
  }
  return {
    badge,
    badgeClass,
    formatted: value === null ? '—' : value.toFixed(1),
    explanation: 'Curah hujan bulanan; kisaran 125–210 mm/bulan tergolong seimbang.',
  };
}

export const MetricCard: React.FC<MetricCardProps> = ({
  title,
  metric,
  variant,
}) => {
  if (variant === 'primary') {
    return (
      <div className="p-5 rounded-2xl bg-gradient-to-br from-[#164A32] via-[#195338] to-[#1E6242] text-white flex flex-col justify-between shadow-sm relative overflow-hidden border border-[#164A32] group hover:shadow-md transition-all">
        <div className="flex items-center justify-between gap-2 min-w-0 relative z-10">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 shrink-0 rounded-full bg-[#CFEF8A]" />
            <span
              title={title}
              className="text-[11px] font-extrabold text-[#E2F2E5] uppercase tracking-wide whitespace-nowrap truncate"
            >
              {title}
            </span>
          </div>
          {metric.value !== null && (
            <span className="shrink-0 whitespace-nowrap rounded-full bg-[#236345] px-2.5 py-0.5 text-[11px] font-bold text-[#D7F0BC]">
              {(metric.value * 10).toFixed(1)} ku/ha
            </span>
          )}
        </div>

        <div className="my-3.5 flex flex-nowrap items-baseline gap-1.5 relative z-10">
          <span className="text-3xl sm:text-4xl font-black text-white tracking-tight whitespace-nowrap">
            {metric.value === null ? '—' : metric.value.toFixed(2)}
          </span>
          <span className="text-sm font-bold text-[#D5E6D9] whitespace-nowrap">{metric.unit}</span>
        </div>

        <div className="relative z-10 pt-3 border-t border-white/15 text-[13px] text-[#D5E6D9] leading-relaxed">
          Rata-rata hasil panen gabah per hektar (1 ton/ha = 10 ku/ha).
        </div>
      </div>
    );
  }

  const variantStyles = {
    ndvi: {
      card: 'bg-[#E1EFE2] border-[#A9CCA9] border-t-4 border-t-[#287A4A]',
      title: 'text-[#123A27]',
      value: 'text-[#123A27]',
      unit: 'text-[#284836]',
      divider: 'border-[#B6D3B7]',
      caption: 'text-[#284836]',
      dot: 'bg-[#287A4A]',
    },
    lst: {
      card: 'bg-[#F5EBD6] border-[#D9C08C] border-t-4 border-t-[#B67B1F]',
      title: 'text-[#5E3F0E]',
      value: 'text-[#5E3F0E]',
      unit: 'text-[#6B4F1F]',
      divider: 'border-[#E0CBA0]',
      caption: 'text-[#6B4F1F]',
      dot: 'bg-[#B67B1F]',
    },
    rainfall: {
      card: 'bg-[#E1EEF4] border-[#A7CADB] border-t-4 border-t-[#2B6F8E]',
      title: 'text-[#144359]',
      value: 'text-[#144359]',
      unit: 'text-[#235269]',
      divider: 'border-[#B5D2E0]',
      caption: 'text-[#235269]',
      dot: 'bg-[#2B6F8E]',
    },
  }[variant];

  const meta = getSecondaryMeta(variant, metric.value);

  return (
    <div
      className={`p-5 rounded-2xl border ${variantStyles.card} flex flex-col justify-between shadow-sm hover:shadow-md transition-all group`}
    >
      <div className="flex items-center justify-between gap-2 min-w-0">
        <span
          title={title}
          className={`text-[11px] font-extrabold ${variantStyles.title} uppercase tracking-wide whitespace-nowrap truncate`}
        >
          {title}
        </span>
        {metric.value !== null ? (
          <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap shrink-0 ${meta.badgeClass}`}>
            {meta.badge}
          </span>
        ) : (
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${variantStyles.dot}`} />
        )}
      </div>

      <div className="my-3.5 flex flex-nowrap items-baseline gap-1.5">
        <span className={`text-3xl sm:text-4xl font-black ${variantStyles.value} tracking-tight whitespace-nowrap`}>
          {meta.formatted}
        </span>
        <span className={`text-sm font-bold ${variantStyles.unit} whitespace-nowrap`}>
          {variant === 'rainfall' ? 'mm/bln' : metric.unit}
        </span>
      </div>

      <div className={`pt-3 border-t ${variantStyles.divider} text-[13px] leading-relaxed ${variantStyles.caption}`}>
        {meta.explanation}
      </div>
    </div>
  );
};
