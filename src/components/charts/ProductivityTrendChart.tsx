import React from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';

interface TrendItem {
  year: number;
  realisasi: number | null;
}

interface ProductivityTrendChartProps {
  data: TrendItem[];
  selectedYear?: number;
  averageYield?: number | null;
}

export const ProductivityTrendChart: React.FC<ProductivityTrendChartProps> = ({
  data,
  selectedYear,
  averageYield,
}) => {
  return (
    <div className="w-full h-72 sm:h-80">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 14, right: 20, left: -10, bottom: 0 }}>
          <defs>
            <linearGradient id="trendGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#287A4A" stopOpacity={0.3} />
              <stop offset="60%" stopColor="#C8DDAF" stopOpacity={0.12} />
              <stop offset="95%" stopColor="#C8DDAF" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#E2EAE2" vertical={false} />
          <XAxis
            dataKey="year"
            stroke="#5F7061"
            fontSize={12}
            tickLine={false}
            axisLine={{ stroke: '#D8E3CC' }}
          />
          <YAxis
            domain={['auto', 'auto']}
            stroke="#5F7061"
            fontSize={12}
            tickLine={false}
            axisLine={{ stroke: '#D8E3CC' }}
            unit=" t/ha"
          />
          {averageYield != null && (
            <ReferenceLine
              y={averageYield}
              stroke="#C58B2A"
              strokeWidth={1.5}
              strokeOpacity={0.85}
              label={{
                value: `Rata-rata ${averageYield.toFixed(2)} t/ha`,
                position: 'insideTopLeft',
                fill: '#8E6218',
                fontSize: 11,
                fontWeight: 700,
              }}
            />
          )}
          <Tooltip
            content={({ active, payload, label }) => {
              if (active && payload && payload.length) {
                const item = payload[0].payload as TrendItem;
                return (
                  <div className="bg-[#FFFDF7] p-3 rounded-xl border border-[#D8E3CC] shadow-md text-xs font-sans">
                    <p className="font-bold text-[#164A32] text-sm mb-1.5">Tahun {label}</p>
                    {item.realisasi !== null && (
                      <div className="flex items-center justify-between gap-4 py-0.5">
                        <span className="text-[#5F7061] flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#164A32]" />
                          Produktivitas aktual:
                        </span>
                        <strong className="text-[#164A32]">{item.realisasi} ton/ha</strong>
                      </div>
                    )}
                  </div>
                );
              }
              return null;
            }}
          />
          <Legend
            verticalAlign="top"
            align="right"
            wrapperStyle={{ paddingBottom: '12px', fontSize: '12px' }}
            formatter={() => (
              <span className="text-xs font-semibold text-[#164A32]">
                Produktivitas aktual tahunan
              </span>
            )}
          />
          <Area
            type="monotone"
            dataKey="realisasi"
            stroke="#287A4A"
            strokeWidth={2.5}
            fillOpacity={1}
            fill="url(#trendGradient)"
            dot={(dotProps) => {
              const { cx, cy, payload } = dotProps as {
                cx?: number;
                cy?: number;
                payload?: TrendItem;
              };
              if (cx === undefined || cy === undefined || payload?.realisasi == null) {
                return <g key={`empty-${payload?.year ?? 'x'}`} />;
              }
              const isSelected = selectedYear !== undefined && payload.year === selectedYear;
              return (
                <circle
                  key={`dot-${payload.year}`}
                  cx={cx}
                  cy={cy}
                  r={isSelected ? 6 : 4}
                  fill={isSelected ? '#CFEF8A' : '#287A4A'}
                  stroke={isSelected ? '#164A32' : '#FFFDF7'}
                  strokeWidth={isSelected ? 2.5 : 2}
                />
              );
            }}
            activeDot={{ r: 6, fill: '#164A32' }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
};
