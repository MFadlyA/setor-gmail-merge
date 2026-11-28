'use client';

import React, { useState } from 'react';
import { Card, CardContent } from '@/components/admin/ui/card';
import { ChartConfig, ChartContainer, ChartTooltip } from '@/components/admin/ui/line-charts-9';
import { RefreshCw, Eye, EyeOff, MousePointerClick } from 'lucide-react';
import { CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from 'recharts';

export interface ChartPoint {
  date: string;
  previous?: Omit<ChartPoint, 'previous' | 'date'> | null;
  bucketKey?: string;
  fullDate?: string;
  amount: number;
  count: number;
  freshAmount?: number;
  freshCount?: number;
  bebasAmount?: number;
  bebasCount?: number;
}

type MetricMode = 'amount' | 'count';
type CategoryViewMode = 'all' | 'split' | 'good' | 'bebas';

const chartConfig = {
  primary: {
    label: 'Total',
    color: '#c084fc',
  },
  fresh: {
    label: 'Gmail Fresh',
    color: '#34d399',
  },
  bebas: {
    label: 'Gmail Bebas',
    color: '#38bdf8',
  },
} satisfies ChartConfig;

interface TooltipProps {
  active?: boolean;
  payload?: Array<{
    payload: ChartPoint;
  }>;
}

const CustomTooltip = ({
  active,
  payload,
  categoryMode,
}: TooltipProps & { categoryMode: CategoryViewMode }) => {
  if (!active || !payload || !payload.length) return null;
  const point = payload[0].payload;

  const totalRp =
    categoryMode === 'good'
      ? Number(point.freshAmount ?? point.amount ?? 0)
      : categoryMode === 'bebas'
        ? Number(point.bebasAmount ?? 0)
        : Number(point.amount || 0);

  const totalCount =
    categoryMode === 'good'
      ? Number(point.freshCount ?? point.count ?? 0)
      : categoryMode === 'bebas'
        ? Number(point.bebasCount ?? 0)
        : Number(point.count || 0);

  const freshCount = Number(point.freshCount ?? 0);
  const bebasCount = Number(point.bebasCount ?? 0);
  const freshRp = Number(point.freshAmount ?? 0);
  const bebasRp = Number(point.bebasAmount ?? 0);

  return (
    <div className="bg-zinc-950/95 border border-zinc-700/90 rounded-xl p-3 shadow-2xl text-xs space-y-1.5 min-w-[190px]">
      <div className="flex items-center justify-between gap-3 border-b border-zinc-800 pb-1.5">
        <span className="font-semibold text-zinc-200">{point.fullDate || point.date}</span>
        <span className="text-[10px] text-purple-300 font-medium">Klik titik untuk detail</span>
      </div>

      <div className="flex items-center justify-between gap-3 pt-0.5">
        <span className="text-zinc-400">Jumlah Setoran:</span>
        <span className="font-bold text-emerald-400 font-mono">
          {totalCount.toLocaleString('id-ID')} Akun
        </span>
      </div>

      <div className="flex items-center justify-between gap-3">
        <span className="text-zinc-400">Total Nominal:</span>
        <span className="font-bold text-white font-mono">
          Rp {totalRp.toLocaleString('id-ID')}
        </span>
      </div>

      {point.previous && (
        <div className="border-t border-zinc-800 pt-1.5">
          <p className="text-zinc-400">Garis putus-putus · {point.previous.fullDate}</p>
          {(categoryMode === 'split' ? ['good', 'bebas'] : [categoryMode]).map((category) => {
            const prev = point.previous!;
            const count = category === 'good' ? prev.freshCount : category === 'bebas' ? prev.bebasCount : prev.count;
            const amount = category === 'good' ? prev.freshAmount : category === 'bebas' ? prev.bebasAmount : prev.amount;
            return <p key={category}>{category === 'good' ? 'Fresh · ' : category === 'bebas' ? 'Bebas · ' : ''}{count} akun · Rp {amount?.toLocaleString('id-ID')}</p>;
          })}
        </div>
      )}
      {(freshCount > 0 || bebasCount > 0 || categoryMode === 'split') && (
        <div className="border-t border-zinc-800/80 pt-1.5 mt-1 space-y-1 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Gmail Fresh:
            </span>
            <span className="font-mono text-zinc-200">
              {freshCount} akun • Rp {freshRp.toLocaleString('id-ID')}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sky-300">
              <span className="h-2 w-2 rounded-full bg-sky-400" />
              Gmail Bebas:
            </span>
            <span className="font-mono text-zinc-200">
              {bebasCount} akun • Rp {bebasRp.toLocaleString('id-ID')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

function formatYAxisTick(value: number, metricMode: MetricMode): string {
  if (metricMode === 'count') {
    return Number.isInteger(value) ? `${value}` : '';
  }
  if (value >= 1_000_000) return `Rp ${(value / 1_000_000).toFixed(1)}jt`;
  if (value >= 1_000) return `Rp ${(value / 1_000).toFixed(value % 1000 === 0 ? 0 : 1)}rb`;
  return `Rp ${value}`;
}

export function LineChart9({
  className = '',
  onRefresh,
  isRefreshing,
  timeframe = 'All',
  onTimeframeChange,
  gmailDisetor,
  hargaGmail,
  isBalanceHidden = false,
  onToggleHideBalance,
  chartData,
  periodComparison,
  totalAmount,
  selectedBucketKey,
  onSelectPoint,
}: {
  className?: string;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  timeframe?: string;
  onTimeframeChange?: (period: string) => void;
  gmailDisetor?: number | string;
  hargaGmail?: number | string;
  isBalanceHidden?: boolean;
  onToggleHideBalance?: () => void;
  chartData?: ChartPoint[];
  periodComparison?: { currentCount: number; previousCount: number; currentAmount: number; previousAmount: number; label: string } | null;
  totalAmount?: number;
  selectedBucketKey?: string | null;
  onSelectPoint?: (point: ChartPoint | null) => void;
}) {
  const [internalTimeframe, setInternalTimeframe] = useState<string>('All');
  const [metricMode, setMetricMode] = useState<MetricMode>('amount');
  const [categoryMode, setCategoryMode] = useState<CategoryViewMode>('all');

  const activeTimeframe = timeframe || internalTimeframe;
  const handleTimeframeSelect = (period: string) => {
    setInternalTimeframe(period);
    onSelectPoint?.(null);
    if (onTimeframeChange) {
      onTimeframeChange(period);
    }
  };

  const activeData = React.useMemo(() => {
    const raw: ChartPoint[] =
      chartData && chartData.length > 0
        ? chartData
        : [{ date: 'Hari Ini', bucketKey: 'today', fullDate: 'Hari Ini', amount: 0, count: 0, freshAmount: 0, freshCount: 0, bebasAmount: 0, bebasCount: 0 }];

    return raw.map((pt) => {
      const freshVal = metricMode === 'amount' ? Number(pt.freshAmount ?? 0) : Number(pt.freshCount ?? 0);
      const bebasVal = metricMode === 'amount' ? Number(pt.bebasAmount ?? 0) : Number(pt.bebasCount ?? 0);
      const totalVal = metricMode === 'amount' ? Number(pt.amount ?? 0) : Number(pt.count ?? 0);
      const primaryVal =
        categoryMode === 'good'
          ? freshVal
          : categoryMode === 'bebas'
            ? bebasVal
            : totalVal;

      return {
        ...pt,
        primaryVal,
        freshVal,
        bebasVal,
      };
    });
  }, [chartData, metricMode, categoryMode]);

  const summaryTotals = React.useMemo(() => {
    let rp = 0;
    let akun = 0;
    for (const pt of activeData) {
      if (categoryMode === 'good') {
        rp += Number(pt.freshAmount ?? 0);
        akun += Number(pt.freshCount ?? 0);
      } else if (categoryMode === 'bebas') {
        rp += Number(pt.bebasAmount ?? 0);
        akun += Number(pt.bebasCount ?? 0);
      } else {
        rp += Number(pt.amount ?? 0);
        akun += Number(pt.count ?? 0);
      }
    }
    if (categoryMode === 'all' && typeof totalAmount === 'number') {
      rp = totalAmount;
    }
    return { rp, akun };
  }, [activeData, categoryMode, totalAmount]);

  const highVal = Math.max(0, ...activeData.map((d) => d.primaryVal));
  const selectedPoint = activeData.find(
    (d) => selectedBucketKey && (d.bucketKey || d.date) === selectedBucketKey
  );

  const lineColor =
    categoryMode === 'good'
      ? '#34d399'
      : categoryMode === 'bebas'
        ? '#38bdf8'
        : '#c084fc';
  const strokeGlow =
    categoryMode === 'good'
      ? 'rgba(52, 211, 153, 0.55)'
      : categoryMode === 'bebas'
        ? 'rgba(56, 189, 248, 0.55)'
        : 'rgba(168, 85, 247, 0.7)';

  const handlePointClick = (pt?: ChartPoint | null) => {
    if (!pt || !onSelectPoint) return;
    const key = pt.bucketKey || pt.date;
    if (selectedBucketKey === key) {
      onSelectPoint(null);
    } else {
      onSelectPoint(pt);
    }
  };

  return (
    <Card className={`w-full max-w-full overflow-hidden bg-zinc-900/90 border border-zinc-800 shadow-sm ${className}`}>
      <CardContent className="flex flex-col items-stretch gap-4 p-3.5 sm:p-5">
        {/* Top Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-2xl sm:text-3xl font-bold text-white tracking-tight font-mono">
                {metricMode === 'count'
                  ? `${summaryTotals.akun.toLocaleString('id-ID')} Akun`
                  : isBalanceHidden
                    ? 'Rp ***'
                    : `Rp ${summaryTotals.rp.toLocaleString('id-ID')}`}
              </span>
              {metricMode === 'count' ? (
                <span className="text-xs font-mono font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded-lg">
                  Rp {summaryTotals.rp.toLocaleString('id-ID')}
                </span>
              ) : (
                <span className="text-xs font-mono font-semibold text-purple-300 bg-purple-500/10 border border-purple-500/25 px-2 py-0.5 rounded-lg">
                  {summaryTotals.akun.toLocaleString('id-ID')} Akun
                </span>
              )}
              {onToggleHideBalance && (
                <button
                  type="button"
                  onClick={onToggleHideBalance}
                  className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
                  title={isBalanceHidden ? 'Tampilkan Saldo Kartu KPI' : 'Sembunyikan Saldo Kartu KPI'}
                >
                  {isBalanceHidden ? (
                    <EyeOff className="w-4 h-4 text-zinc-400 hover:text-zinc-200" />
                  ) : (
                    <Eye className="w-4 h-4 text-zinc-400 hover:text-zinc-200" />
                  )}
                </button>
              )}
            </div>
            {periodComparison && (
              <p className="text-xs text-zinc-300">
                Garis putus-putus = periode sebelumnya. Semua kategori · {periodComparison.currentCount} akun vs {periodComparison.previousCount} akun ({periodComparison.label})
                {!isBalanceHidden && ` · Rp ${periodComparison.currentAmount.toLocaleString('id-ID')} vs Rp ${periodComparison.previousAmount.toLocaleString('id-ID')}`}
              </p>
            )}
            <p className="text-[11px] text-zinc-400 flex items-center gap-1.5">
              <MousePointerClick className="w-3.5 h-3.5 text-purple-400 shrink-0" />
              <span>Arahkan kursor untuk detail angka asli, atau klik titik tanggal untuk melihat daftar setoran hari itu.</span>
            </p>
          </div>

          {/* Right Controls: Refresh + Timeframe */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-zinc-950/80 p-0.5 rounded-lg border border-zinc-800 overflow-x-auto max-w-full no-scrollbar">
              {['1D', '3D', '7D', '14D', '30D', 'All'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleTimeframeSelect(d)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition-all cursor-pointer border whitespace-nowrap ${
                    activeTimeframe === d
                      ? 'bg-zinc-800 text-purple-300 font-semibold border-zinc-700/80 shadow-xs'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900 border-transparent'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                className="h-8 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 transition-all cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            )}
          </div>
        </div>

        {/* Explorer Toggles Row: Metric (Total Rp vs Jumlah Akun) + Category (Semua / Fresh vs Bebas / Fresh / Bebas) */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs border-y border-zinc-800/80 py-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <div className="flex items-center gap-1.5">
              <span className="text-zinc-400">Gmail Disetor:</span>
              <span className="font-semibold text-white font-mono">
                {gmailDisetor !== undefined
                  ? typeof gmailDisetor === 'number'
                    ? `${gmailDisetor.toLocaleString('id-ID')} Akun`
                    : gmailDisetor
                  : `${summaryTotals.akun.toLocaleString('id-ID')} Akun`}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-zinc-400">Harga Fresh:</span>
              <span className="font-semibold text-emerald-400 font-mono">
                {hargaGmail !== undefined
                  ? typeof hargaGmail === 'number'
                    ? `Rp ${hargaGmail.toLocaleString('id-ID')}`
                    : hargaGmail
                  : 'Rp 1.500'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Toggle Metric: Total Rp vs Jumlah Akun */}
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5">
              {[
                { id: 'amount' as const, label: 'Total Rp' },
                { id: 'count' as const, label: 'Jumlah Akun' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMetricMode(m.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                    metricMode === m.id
                      ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                      : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Toggle Category: Semua / Fresh vs Bebas / Fresh / Bebas */}
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 overflow-x-auto max-w-full no-scrollbar">
              {[
                { id: 'all' as const, label: 'Semua' },
                { id: 'split' as const, label: 'Fresh vs Bebas' },
                { id: 'good' as const, label: 'Fresh' },
                { id: 'bebas' as const, label: 'Bebas' },
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategoryMode(c.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    categoryMode === c.id
                      ? c.id === 'good'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : c.id === 'bebas'
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                          : 'bg-zinc-800 text-white border border-zinc-700'
                      : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Legend when split mode is active */}
        {categoryMode === 'split' && (
          <div className="flex items-center gap-4 text-[11px] px-1 -mb-1">
            <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
              Gmail Fresh
            </span>
            <span className="inline-flex items-center gap-1.5 text-sky-300 font-medium">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
              Gmail Lama / Bebas
            </span>
          </div>
        )}

        {/* Chart */}
        <div className="grow min-w-0">
          <ChartContainer
            config={chartConfig}
            className="h-72 sm:h-80 w-full min-w-0 cursor-pointer [&_.recharts-curve.recharts-tooltip-cursor]:stroke-initial"
          >
            <ComposedChart
              data={activeData}
              margin={{
                top: 20,
                right: 15,
                left: 10,
                bottom: 10,
              }}
              onClick={(state: any) => {
                const clicked = state?.activePayload?.[0]?.payload as ChartPoint | undefined;
                if (clicked) handlePointClick(clicked);
              }}
            >
              <defs>
                <pattern id="dotGrid" x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse">
                  <circle cx="10" cy="10" r="1" fill="#3f3f46" fillOpacity="0.4" />
                </pattern>
                <filter id="dotShadow" x="-50%" y="-50%" width="200%" height="200%">
                  <feDropShadow dx="2" dy="3" stdDeviation="3" floodColor="rgba(0,0,0,0.8)" />
                </filter>
                <filter id="lineShadow" x="-100%" y="-100%" width="300%" height="300%">
                  <feDropShadow dx="2" dy="4" stdDeviation="12" floodColor={strokeGlow} />
                </filter>
              </defs>

              <rect x="0" y="0" width="100%" height="100%" fill="url(#dotGrid)" style={{ pointerEvents: 'none' }} />

              <CartesianGrid
                strokeDasharray="4 8"
                stroke="#27272a"
                strokeOpacity={0.8}
                horizontal={true}
                vertical={false}
              />

              {selectedPoint && (
                <ReferenceLine
                  x={selectedPoint.date}
                  stroke="#f59e0b"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
              )}

              <XAxis
                dataKey="date"
                axisLine={false}
                tickLine={false}
                height={30}
                tick={{ fontSize: 11, fill: '#a1a1aa' }}
                tickMargin={8}
                interval="preserveStartEnd"
              />

              <YAxis
                axisLine={false}
                tickLine={false}
                width={64}
                allowDecimals={false}
                tick={{ fontSize: 11, fill: '#a1a1aa' }}
                tickFormatter={(value) => formatYAxisTick(Number(value), metricMode)}
                tickMargin={8}
              />

              <ChartTooltip
                content={<CustomTooltip categoryMode={categoryMode} />}
                cursor={{ strokeDasharray: '3 3', stroke: '#a1a1aa', strokeOpacity: 0.45 }}
              />

              {periodComparison && (categoryMode === 'split' ? ['good', 'bebas'] : [categoryMode]).map((category) => {
                const dataKey = category === 'good' ? (metricMode === 'count' ? 'freshCount' : 'freshAmount')
                  : category === 'bebas' ? (metricMode === 'count' ? 'bebasCount' : 'bebasAmount') : metricMode;
                return <Line key={category} type="monotone" dataKey={`previous.${dataKey}`}
                  stroke={category === 'good' ? '#34d399' : category === 'bebas' ? '#38bdf8' : lineColor}
                  strokeDasharray="5 4" strokeOpacity={0.7} dot={false} activeDot={false} isAnimationActive={false} />;
              })}
              {categoryMode === 'split' ? (
                <>
                  <Line
                    key={`${activeTimeframe}-${metricMode}-fresh`}
                    type="monotone"
                    dataKey="freshVal"
                    name="Gmail Fresh"
                    stroke="#34d399"
                    strokeWidth={2.5}
                    isAnimationActive={true}
                    animationDuration={450}
                    dot={{ r: 3, fill: '#34d399', strokeWidth: 0 }}
                    activeDot={{
                      r: 6,
                      fill: '#34d399',
                      stroke: '#ffffff',
                      strokeWidth: 2,
                      onClick: (_e: any, payload: any) => handlePointClick(payload?.payload),
                    }}
                  />
                  <Line
                    key={`${activeTimeframe}-${metricMode}-bebas`}
                    type="monotone"
                    dataKey="bebasVal"
                    name="Gmail Bebas"
                    stroke="#38bdf8"
                    strokeWidth={2.5}
                    isAnimationActive={true}
                    animationDuration={450}
                    dot={{ r: 3, fill: '#38bdf8', strokeWidth: 0 }}
                    activeDot={{
                      r: 6,
                      fill: '#38bdf8',
                      stroke: '#ffffff',
                      strokeWidth: 2,
                      onClick: (_e: any, payload: any) => handlePointClick(payload?.payload),
                    }}
                  />
                </>
              ) : (
                <Line
                  key={`${activeTimeframe}-${metricMode}-${categoryMode}`}
                  type="monotone"
                  dataKey="primaryVal"
                  stroke={lineColor}
                  strokeWidth={2.5}
                  filter="url(#lineShadow)"
                  isAnimationActive={true}
                  animationDuration={500}
                  animationEasing="ease-in-out"
                  dot={(props) => {
                    const { cx, cy, payload } = props;
                    const key = payload.bucketKey || payload.date;
                    const isSelected = selectedBucketKey === key;
                    const isPeak = payload.primaryVal > 0 && payload.primaryVal === highVal;
                    if (isSelected || isPeak) {
                      return (
                        <circle
                          key={`dot-${key}`}
                          cx={cx}
                          cy={cy}
                          r={isSelected ? 6 : 4.5}
                          fill={isSelected ? '#f59e0b' : lineColor}
                          stroke="#ffffff"
                          strokeWidth={2}
                          filter="url(#dotShadow)"
                        />
                      );
                    }
                    return <g key={`dot-${key}`} />;
                  }}
                  activeDot={{
                    r: 6,
                    fill: lineColor,
                    stroke: '#ffffff',
                    strokeWidth: 2,
                    filter: 'url(#dotShadow)',
                    onClick: (_e: any, payload: any) => handlePointClick(payload?.payload),
                  }}
                />
              )}
            </ComposedChart>
          </ChartContainer>
        </div>
      </CardContent>
    </Card>
  );
}

export default LineChart9;
