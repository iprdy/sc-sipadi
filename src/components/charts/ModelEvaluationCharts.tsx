import React from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface ModelChartPoint {
  period: string;
  actual?: number | null;
  prediction?: number | null;
  baseline?: number | null;
  tuned?: number | null;
  baselineError?: number | null;
  tunedError?: number | null;
}

interface ModelSeries {
  key: 'prediction' | 'baseline' | 'tuned' | 'baselineError' | 'tunedError';
  name: string;
  color: string;
}

interface ModelChartProps {
  data: ModelChartPoint[];
  series: ModelSeries[];
  unit: string;
}

export const ModelPredictionChart: React.FC<ModelChartProps> = ({
  data,
  series,
  unit,
}) => (
  <div className="h-72 w-full sm:h-80">
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 12, right: 20, left: 0, bottom: 4 }}>
        <CartesianGrid stroke="#E2EAE2" />
        <XAxis dataKey="period" stroke="#5F7061" fontSize={11} />
        <YAxis
          stroke="#5F7061"
          fontSize={11}
          unit={` ${unit}`}
          domain={['auto', 'auto']}
        />
        <Tooltip
          content={({ active, payload, label }) => {
            if (!active || !payload || !payload.length) return null;
            return (
              <div className="rounded-xl border border-[#D8E3CC] bg-[#FFFDF7] p-3 text-xs shadow-md">
                <p className="mb-1.5 font-bold text-[#164A32]">{label}</p>
                {payload.map((entry) => {
                  const val = typeof entry.value === 'number' ? entry.value : Number(entry.value);
                  if (!Number.isFinite(val)) return null;
                  return (
                    <div key={String(entry.dataKey)} className="flex items-center justify-between gap-4 py-0.5">
                      <span className="flex items-center gap-1.5 text-[#5F7061]">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: entry.color || '#164A32' }}
                        />
                        {entry.name}:
                      </span>
                      <strong className="text-[#164A32]">
                        {val.toFixed(2)} {unit} ({(val / 10).toFixed(2)} t/ha)
                      </strong>
                    </div>
                  );
                })}
              </div>
            );
          }}
        />
        <Legend />
        {data.some((point) => point.actual !== undefined) && (
          <Line
            type="monotone"
            dataKey="actual"
            name="Produktivitas aktual"
            stroke="#164A32"
            strokeWidth={2.5}
            dot={{ r: 3 }}
            connectNulls={false}
          />
        )}
        {series.map((item) => (
          <Line
            key={item.key}
            type="monotone"
            dataKey={item.key}
            name={item.name}
            stroke={item.color}
            strokeWidth={2.5}
            dot={{ r: 3.5 }}
            connectNulls={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  </div>
);

export const ModelErrorChart: React.FC<Omit<ModelChartProps, 'unit'>> = ({
  data,
  series,
}) => (
  <div className="h-64 w-full sm:h-72">
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 12, right: 20, left: 0, bottom: 4 }}>
        <CartesianGrid stroke="#E2EAE2" />
        <XAxis dataKey="period" stroke="#5F7061" fontSize={11} />
        <YAxis stroke="#5F7061" fontSize={11} unit=" ku/ha" />
        <ReferenceLine y={0} stroke="#5F7061" />
        <Tooltip
          content={({ active, payload, label }) => {
            if (!active || !payload || !payload.length) return null;
            return (
              <div className="rounded-xl border border-[#D8E3CC] bg-[#FFFDF7] p-3 text-xs shadow-md">
                <p className="mb-1.5 font-bold text-[#164A32]">{label}</p>
                {payload.map((entry) => {
                  const val = typeof entry.value === 'number' ? entry.value : Number(entry.value);
                  if (!Number.isFinite(val)) return null;
                  const note = val > 0 ? 'lebih tinggi' : val < 0 ? 'lebih rendah' : 'tepat';
                  return (
                    <div key={String(entry.dataKey)} className="flex items-center justify-between gap-4 py-0.5">
                      <span className="flex items-center gap-1.5 text-[#5F7061]">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: entry.color || '#287A4A' }}
                        />
                        {entry.name}:
                      </span>
                      <strong className="text-[#164A32]">
                        {val >= 0 ? `+${val.toFixed(2)}` : val.toFixed(2)} ku/ha ({note})
                      </strong>
                    </div>
                  );
                })}
              </div>
            );
          }}
        />
        <Legend />
        {series.map((item) => (
          <Line
            key={item.key}
            type="monotone"
            dataKey={item.key}
            name={item.name}
            stroke={item.color}
            strokeWidth={2.5}
            dot={{ r: 3.5 }}
            connectNulls={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  </div>
);
