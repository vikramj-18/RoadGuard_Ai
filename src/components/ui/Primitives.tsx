import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Info,
  ShieldAlert,
  X,
} from 'lucide-react';

export function cn(...inputs: Array<string | undefined | false | null>) {
  return twMerge(clsx(inputs));
}

export const FIELD_CLASS =
  'w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 outline-none focus:border-[#39A9FF] focus:ring-2 focus:ring-[#39A9FF]/20 transition-colors disabled:opacity-50';

export function getChartTheme(theme: 'dark' | 'light') {
  return {
    grid: theme === 'dark' ? '#1E2D44' : '#E2E8F0',
    axis: theme === 'dark' ? '#94A3B8' : '#64748B',
    tooltipStyle: {
      backgroundColor: theme === 'dark' ? '#101827' : '#FFFFFF',
      borderColor: theme === 'dark' ? '#1E2D44' : '#E2E8F0',
      borderRadius: 10,
      fontSize: 12,
      color: theme === 'dark' ? '#F1F5F9' : '#0F172A',
      boxShadow: theme === 'dark' ? '0 10px 30px rgba(0,0,0,0.45)' : '0 8px 20px rgba(15,23,42,0.1)',
    },
    cursorFill: theme === 'dark' ? 'rgba(57,169,255,0.08)' : 'rgba(57,169,255,0.07)',
  };
}

export function Panel({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        'bg-white dark:bg-[#141F30] border border-slate-200/90 dark:border-[#1E2D44] rounded-xl',
        className
      )}
    >
      {children}
    </div>
  );
}

export function PanelHeader({
  title,
  subtitle,
  icon,
  action,
  className,
}: {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'px-5 py-4 border-b border-slate-200/80 dark:border-[#1E2D44] flex flex-wrap items-center justify-between gap-3',
        className
      )}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {icon && <span className="text-[#39A9FF] shrink-0">{icon}</span>}
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
}

export function SectionTitle({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200/90 dark:border-[#1E2D44]">
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 text-balance leading-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="text-[13px] text-slate-600 dark:text-slate-400 max-w-3xl leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
}

export function MetricCard({
  label,
  value,
  meta,
  tone = 'neutral',
  icon,
  loading,
  onClick,
}: {
  label: string;
  value: string | number;
  meta?: string;
  tone?: 'neutral' | 'primary' | 'cyan' | 'warning' | 'danger' | 'success';
  icon?: React.ReactNode;
  loading?: boolean;
  onClick?: () => void;
}) {
  const toneClass = {
    neutral: 'text-slate-900 dark:text-slate-50',
    primary: 'text-[#0284c7] dark:text-[#39A9FF]',
    cyan: 'text-[#0d9488] dark:text-[#26D9C8]',
    warning: 'text-[#d97706] dark:text-[#FFB84D]',
    danger: 'text-[#e11d48] dark:text-[#FF5268]',
    success: 'text-[#059669] dark:text-[#38D99B]',
  }[tone];

  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={cn(
        'group text-left bg-white dark:bg-[#141F30] border border-slate-200/90 dark:border-[#1E2D44] rounded-xl p-4 transition-all duration-150 w-full',
        onClick && 'hover:border-[#39A9FF]/55 hover:bg-slate-50/70 dark:hover:bg-[#182538] cursor-pointer'
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">{label}</p>
        {onClick ? (
          <ArrowUpRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-[#39A9FF] transition-colors shrink-0" />
        ) : icon ? (
          <span className="text-slate-400 dark:text-slate-500 shrink-0">{icon}</span>
        ) : null}
      </div>
      {loading ? (
        <div className="mt-2.5 h-7 w-16 rounded-md rg-skeleton" />
      ) : (
        <p className={cn('mt-2 text-2xl font-semibold tabular-nums font-mono tracking-tight leading-none', toneClass)}>
          {value}
        </p>
      )}
      {meta && (
        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400 truncate">{meta}</p>
      )}
    </Tag>
  );
}

/**
 * Unboxed semantic risk tier label pairing explicit text and subtle glyph with color
 * so severity is never conveyed by hue alone (Zero-Pill Discipline).
 */
export function RiskLabel({ level }: { level: string }) {
  const normalized = level.toLowerCase();
  const config =
    normalized === 'critical'
      ? { color: 'text-[#e11d48] dark:text-[#FF5268]', Icon: ShieldAlert }
      : normalized === 'high'
        ? { color: 'text-[#d97706] dark:text-[#FFB84D]', Icon: AlertTriangle }
        : normalized === 'moderate' || normalized === 'medium'
          ? { color: 'text-[#0284c7] dark:text-[#39A9FF]', Icon: Info }
          : { color: 'text-[#059669] dark:text-[#38D99B]', Icon: CheckCircle2 };

  const label = normalized.charAt(0).toUpperCase() + normalized.slice(1).replace(/_/g, ' ');
  const Icon = config.Icon;
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap shrink-0', config.color)}>
      <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

/**
 * Unboxed honest state label for integrations, cameras, agent executions, and records.
 */
export function StatusLabel({
  status,
  label,
}: {
  status: 'operational' | 'completed' | 'active' | 'verified' | 'calibrated' | 'warning' | 'unconfigured' | 'sample_media' | 'uncalibrated' | 'unavailable' | 'failed' | 'offline' | 'idle' | 'skipped';
  label?: string;
}) {
  const text = label || status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, ' ');
  const style =
    status === 'operational' || status === 'completed' || status === 'active' || status === 'verified' || status === 'calibrated'
      ? { color: 'text-[#059669] dark:text-[#38D99B]', Icon: CheckCircle2 }
      : status === 'failed' || status === 'offline'
        ? { color: 'text-[#e11d48] dark:text-[#FF5268]', Icon: AlertCircle }
        : status === 'unconfigured' || status === 'warning' || status === 'uncalibrated'
          ? { color: 'text-[#d97706] dark:text-[#FFB84D]', Icon: AlertTriangle }
          : status === 'sample_media' || status === 'unavailable'
            ? { color: 'text-[#0284c7] dark:text-[#39A9FF]', Icon: Info }
            : { color: 'text-slate-500 dark:text-slate-400', Icon: Info };

  const Icon = style.Icon;
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap shrink-0', style.color)}>
      <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
      {text}
    </span>
  );
}

export function AlertBanner({
  tone = 'info',
  message,
  onDismiss,
  className,
}: {
  tone?: 'info' | 'success' | 'warning' | 'error';
  message: string;
  onDismiss?: () => void;
  className?: string;
}) {
  const styles = {
    info: {
      box: 'border-[#39A9FF]/35 bg-[#39A9FF]/10 text-slate-800 dark:text-slate-100',
      icon: 'text-[#0284c7] dark:text-[#39A9FF]',
      Icon: Info,
    },
    success: {
      box: 'border-[#38D99B]/35 bg-[#38D99B]/10 text-slate-900 dark:text-slate-100',
      icon: 'text-[#059669] dark:text-[#38D99B]',
      Icon: CheckCircle2,
    },
    warning: {
      box: 'border-[#FFB84D]/40 bg-[#FFB84D]/10 text-slate-900 dark:text-slate-100',
      icon: 'text-[#d97706] dark:text-[#FFB84D]',
      Icon: AlertTriangle,
    },
    error: {
      box: 'border-[#FF5268]/40 bg-[#FF5268]/10 text-[#b91c1c] dark:text-[#ff8595]',
      icon: 'text-[#e11d48] dark:text-[#FF5268]',
      Icon: AlertCircle,
    },
  }[tone];

  const Icon = styles.Icon;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rg-fade-in px-3.5 py-2.5 rounded-lg border flex items-start justify-between gap-3 text-xs',
        styles.box,
        className
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className={cn('w-4 h-4 shrink-0 mt-0.5', styles.icon)} aria-hidden="true" />
        <p className="leading-relaxed break-words">{message}</p>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0 p-0.5"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-slate-100 dark:divide-[#1E2D44]" aria-busy="true" aria-label="Loading records">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="space-y-1.5 flex-1 min-w-0">
            <div className="h-3.5 w-48 max-w-full rounded rg-skeleton" />
            <div className="h-2.5 w-72 max-w-full rounded rg-skeleton" />
          </div>
          <div className="h-4 w-16 rounded rg-skeleton shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function FilterBar<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
}: {
  options: Array<{ value: T; label: string; count?: number }>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#101827] border border-slate-200 dark:border-[#1E2D44]"
    >
      {options.map((opt) => {
        const isActive = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={isActive}
            onClick={() => onChange(opt.value)}
            className={cn(
              'px-3 py-1.5 text-xs font-medium rounded-md transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5',
              isActive
                ? 'bg-white dark:bg-[#1E2D44] text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            )}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span className="font-mono tabular-nums text-[10px] text-slate-400 dark:text-slate-500">
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function EmptyNotice({
  title,
  description,
  icon,
  action,
}: {
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-6 text-center border border-dashed border-slate-300 dark:border-[#1E2D44] rounded-xl bg-slate-50/50 dark:bg-[#101827]/40">
      {icon && (
        <div className="mx-auto mb-3 w-10 h-10 rounded-lg bg-slate-100 dark:bg-[#182538] border border-slate-200 dark:border-[#1E2D44] flex items-center justify-center text-slate-400">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5 flex flex-wrap justify-center gap-2.5">{action}</div>}
    </div>
  );
}

export function PrimaryButton({
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[34px] text-xs font-semibold rounded-lg bg-[#39A9FF] text-[#080D18] hover:bg-[#5cb8ff] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer',
        className
      )}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        'inline-flex items-center justify-center gap-2 px-4 py-2 min-h-[34px] text-xs font-medium rounded-lg border border-slate-300 dark:border-[#1E2D44] bg-white dark:bg-[#141F30] text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#182538] hover:border-slate-400 dark:hover:border-[#2c405e] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer',
        className
      )}
    >
      {children}
    </button>
  );
}
