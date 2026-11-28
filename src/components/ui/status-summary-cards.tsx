'use client';

import { Inbox, CheckCircle2, Clock, XCircle, AlertTriangle } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';

export interface StatusCardItem {
  id?: string;
  title: string;
  value: number | string;
  bg: string;
  svgType?: 'circles' | 'blur2' | 'blur3' | 'blur4';
}

export function StatusSummaryCardItem({
  item,
  index,
  totalItems = 4,
  active = false,
  onClick,
}: {
  item: StatusCardItem;
  index: number;
  totalItems?: number;
  active?: boolean;
  onClick?: () => void;
}) {
  const titleLower = item.title.toLowerCase();
  const theme = titleLower.includes('terima')
    ? {
        wrapper:
          'bg-gradient-to-br from-emerald-950/50 via-[#12151e]/92 to-[#0a0c12]/95 border-emerald-500/30 hover:border-emerald-400/60 shadow-lg shadow-emerald-950/25',
        activeRing: 'ring-2 ring-emerald-400/80 border-emerald-400/80',
        topBar: 'via-emerald-400/70',
        title: 'text-emerald-200/90',
        value: 'text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.3)]',
        iconWrap: 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400',
        Icon: CheckCircle2,
      }
    : titleLower.includes('cek') || titleLower.includes('proses') || titleLower.includes('pending')
    ? {
        wrapper:
          'bg-gradient-to-br from-sky-950/50 via-[#12151e]/92 to-[#0a0c12]/95 border-sky-500/30 hover:border-sky-400/60 shadow-lg shadow-sky-950/25',
        activeRing: 'ring-2 ring-sky-400/80 border-sky-400/80',
        topBar: 'via-sky-400/70',
        title: 'text-sky-200/90',
        value: 'text-sky-400 drop-shadow-[0_0_12px_rgba(56,189,248,0.3)]',
        iconWrap: 'bg-sky-500/15 border-sky-500/30 text-sky-400',
        Icon: Clock,
      }
    : titleLower.includes('tindakan') || titleLower.includes('masalah') || titleLower.includes('kendala')
    ? {
        wrapper:
          'bg-gradient-to-br from-amber-950/50 via-[#12151e]/92 to-[#0a0c12]/95 border-amber-500/30 hover:border-amber-400/60 shadow-lg shadow-amber-950/25',
        activeRing: 'ring-2 ring-amber-400/80 border-amber-400/80',
        topBar: 'via-amber-400/70',
        title: 'text-amber-200/90',
        value: 'text-amber-400 drop-shadow-[0_0_12px_rgba(251,191,36,0.3)]',
        iconWrap: 'bg-amber-500/15 border-amber-500/30 text-amber-400',
        Icon: AlertTriangle,
      }
    : titleLower.includes('tolak') || titleLower.includes('gagal')
    ? {
        wrapper:
          'bg-gradient-to-br from-rose-950/50 via-[#12151e]/92 to-[#0a0c12]/95 border-rose-500/30 hover:border-rose-400/60 shadow-lg shadow-rose-950/25',
        activeRing: 'ring-2 ring-rose-400/80 border-rose-400/80',
        topBar: 'via-rose-400/70',
        title: 'text-rose-200/90',
        value: 'text-rose-400 drop-shadow-[0_0_12px_rgba(251,113,133,0.3)]',
        iconWrap: 'bg-rose-500/15 border-rose-500/30 text-rose-400',
        Icon: XCircle,
      }
    : {
        wrapper:
          'bg-gradient-to-br from-zinc-800/45 via-[#131520]/92 to-[#0b0d14]/95 border-white/12 hover:border-white/25 shadow-lg',
        activeRing: 'ring-2 ring-sky-400/70 border-sky-400/60',
        topBar: 'via-white/40',
        title: 'text-zinc-300',
        value: 'text-white',
        iconWrap: 'bg-white/10 border-white/15 text-zinc-200',
        Icon: Inbox,
      };

  const StatusIcon = theme.Icon;
  const spanFirstOnMobile = totalItems === 5 && index === 0 ? 'col-span-2 sm:col-span-1' : '';
  const sharedClass = `group relative overflow-hidden rounded-2xl border p-4 text-left backdrop-blur-xl transition-all duration-300 hover:-translate-y-1 hover:shadow-2xl ${theme.wrapper} ${
    active ? theme.activeRing : ''
  } ${spanFirstOnMobile} ${onClick ? 'cursor-pointer active:scale-[0.98]' : ''}`;

  const content = (
    <>
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent ${theme.topBar} to-transparent`}
      />
      <div className="relative z-10 flex flex-col justify-between h-full">
        <div className="flex items-center justify-between gap-2">
          <p className={`text-xs sm:text-[0.8rem] font-bold tracking-tight ${theme.title}`}>
            {item.title}
          </p>
          <span
            className={`flex size-7 shrink-0 items-center justify-center rounded-xl border transition-transform duration-300 group-hover:scale-110 ${theme.iconWrap}`}
          >
            <StatusIcon className="size-3.5" aria-hidden="true" />
          </span>
        </div>
        <div className="mt-2.5 flex items-baseline justify-between gap-2">
          <span className={`text-2xl sm:text-3xl font-black tracking-tight tabular-nums ${theme.value}`}>
            {item.value}
          </span>
          {active && (
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white">
              Aktif
            </span>
          )}
        </div>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={sharedClass}
      >
        {content}
      </button>
    );
  }

  return <div className={sharedClass}>{content}</div>;
}

export function StatusSummaryCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="rounded-2xl border border-white/10 bg-zinc-900/60 p-4 shadow-xs"
        >
          <Skeleton className="h-3.5 w-20" />
          <div className="mt-3">
            <Skeleton className="h-8 w-14" />
          </div>
        </div>
      ))}
    </>
  );
}

export function StatusSummaryGrid({
  items,
  isLoading,
  activeId,
  onSelect,
}: {
  items: StatusCardItem[];
  isLoading?: boolean;
  activeId?: string;
  onSelect?: (id: string) => void;
}) {
  const gridColsClass =
    items.length === 5
      ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
      : 'grid-cols-2 sm:grid-cols-4';

  return (
    <div className={`mt-3.5 grid gap-3 ${gridColsClass}`}>
      {isLoading ? (
        <StatusSummaryCardsSkeleton count={items.length || 4} />
      ) : (
        items.map((item, index) => {
          const itemId = item.id || item.title;
          return (
            <StatusSummaryCardItem
              key={itemId}
              item={item}
              index={index}
              totalItems={items.length}
              active={activeId !== undefined ? activeId === itemId : false}
              onClick={onSelect ? () => onSelect(itemId) : undefined}
            />
          );
        })
      )}
    </div>
  );
}
