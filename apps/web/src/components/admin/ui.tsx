'use client'

import { Icon } from '@spendy/ui'
import {
  useEffect,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'

export function AdminPageHeader({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-foreground text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? <p className="text-muted-foreground mt-1 text-sm">{description}</p> : null}
      </div>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  )
}

export function StatCard({
  label,
  value,
  hint,
  icon,
}: {
  label: string
  value: string | number
  hint?: string
  icon?: string
}) {
  return (
    <div className="bg-card border-border rounded-xl border p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-muted-foreground text-sm font-medium">{label}</span>
        {icon ? (
          <div className="bg-secondary flex h-9 w-9 items-center justify-center rounded-lg">
            <Icon name={icon} size={18} className="text-foreground" />
          </div>
        ) : null}
      </div>
      <div className="text-foreground mt-3 text-3xl font-bold tabular-nums tracking-tight">
        {value}
      </div>
      {hint ? <p className="text-muted-foreground mt-1 text-xs">{hint}</p> : null}
    </div>
  )
}

type BadgeVariant = 'default' | 'primary' | 'muted' | 'danger' | 'warning'

const BADGE_CLASSES: Record<BadgeVariant, string> = {
  default: 'bg-secondary text-foreground border-border',
  primary: 'bg-primary/15 text-link border-primary/30',
  muted: 'bg-secondary/60 text-muted-foreground border-border',
  danger: 'bg-destructive/15 text-destructive border-destructive/30',
  warning: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
}

export function Badge({
  children,
  variant = 'default',
}: {
  children: ReactNode
  variant?: BadgeVariant
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${BADGE_CLASSES[variant]}`}
    >
      {children}
    </span>
  )
}

export function AdminButton({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'destructive' | 'ghost'
  size?: 'sm' | 'md'
  loading?: boolean
}) {
  const variants = {
    primary: 'bg-primary text-primary-foreground hover:opacity-90',
    secondary: 'bg-secondary text-foreground border border-border hover:bg-secondary/80',
    destructive: 'bg-destructive text-white hover:opacity-90',
    ghost: 'text-muted-foreground hover:text-foreground hover:bg-secondary/70',
  }
  const sizes = {
    sm: 'h-9 px-3 text-xs rounded-lg',
    md: 'h-10 px-4 text-sm rounded-lg',
  }
  return (
    <button
      type={props.type ?? 'button'}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 font-medium transition-opacity disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {loading ? (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : null}
      {children}
    </button>
  )
}

export function AdminField({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-foreground text-sm font-medium">{label}</label>
      {children}
      {error ? (
        <p className="text-destructive text-xs">{error}</p>
      ) : hint ? (
        <p className="text-muted-foreground text-xs">{hint}</p>
      ) : null}
    </div>
  )
}

export function AdminInput({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`bg-secondary/60 border-border text-foreground placeholder:text-muted-foreground focus:border-primary h-10 w-full rounded-lg border px-3 text-sm outline-none transition-colors ${className}`}
      {...props}
    />
  )
}

export function AdminSelect({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`bg-secondary/60 border-border text-foreground focus:border-primary h-10 w-full rounded-lg border px-3 text-sm outline-none transition-colors ${className}`}
      {...props}
    />
  )
}

export function AdminToggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? 'bg-primary border-primary' : 'bg-secondary border-border'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full transition-transform ${
          checked ? 'bg-primary-foreground translate-x-5' : 'bg-muted-foreground translate-x-1'
        }`}
      />
    </button>
  )
}

export function SlideOver({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="bg-card border-border relative z-10 flex h-full w-full max-w-lg flex-col border-l shadow-2xl"
      >
        <div className="border-border flex items-start justify-between gap-4 border-b px-6 py-4">
          <div className="min-w-0">
            <h2 className="text-foreground truncate text-lg font-semibold tracking-tight">
              {title}
            </h2>
            {subtitle ? <p className="text-muted-foreground mt-0.5 text-xs">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="text-muted-foreground hover:bg-secondary hover:text-foreground flex h-8 w-8 items-center justify-center rounded-lg"
          >
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? (
          <div className="border-border bg-card flex items-center justify-end gap-3 border-t px-6 py-4">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  )
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  destructive = true,
  loading = false,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  message: string
  confirmLabel?: string
  destructive?: boolean
  loading?: boolean
}) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
        onClick={() => {
          if (!loading) onClose()
        }}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="bg-card border-border relative z-10 w-full max-w-md rounded-xl border p-6 shadow-2xl"
      >
        <h3 className="text-foreground text-lg font-semibold tracking-tight">{title}</h3>
        <p className="text-muted-foreground mt-2 text-sm leading-relaxed">{message}</p>
        <div className="mt-6 flex justify-end gap-3">
          <AdminButton variant="secondary" onClick={onClose} disabled={loading}>
            Cancel
          </AdminButton>
          <AdminButton
            variant={destructive ? 'destructive' : 'primary'}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </AdminButton>
        </div>
      </div>
    </div>
  )
}

export function IconPickerGrid({
  icons,
  value,
  color,
  onChange,
}: {
  icons: readonly string[]
  value: string
  color?: string
  onChange: (icon: string) => void
}) {
  return (
    <div className="grid grid-cols-6 gap-2 sm:grid-cols-8">
      {icons.map((icon) => {
        const selected = value === icon
        return (
          <button
            key={icon}
            type="button"
            title={icon}
            onClick={() => onChange(icon)}
            className={`flex h-10 items-center justify-center rounded-lg border transition-colors ${
              selected
                ? 'border-primary bg-primary/15'
                : 'border-border bg-secondary/50 hover:bg-secondary'
            }`}
          >
            <Icon name={icon} size={18} color={selected ? color : undefined} />
          </button>
        )
      })}
    </div>
  )
}

export function ColorPickerRow({
  colors,
  value,
  onChange,
}: {
  colors: readonly string[]
  value: string
  onChange: (color: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {colors.map((hex) => {
        const selected = value.toLowerCase() === hex.toLowerCase()
        return (
          <button
            key={hex}
            type="button"
            title={hex}
            onClick={() => onChange(hex)}
            style={{ backgroundColor: hex }}
            className={`flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform ${
              selected ? 'border-foreground scale-110' : 'border-transparent hover:scale-105'
            }`}
          >
            {selected ? <Icon name="check" size={14} color="#FFFFFF" /> : null}
          </button>
        )
      })}
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: string
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="bg-card border-border flex flex-col items-center justify-center rounded-xl border px-6 py-12 text-center">
      <div className="bg-secondary flex h-12 w-12 items-center justify-center rounded-xl">
        <Icon name={icon} size={22} className="text-muted-foreground" />
      </div>
      <h3 className="text-foreground mt-4 text-base font-semibold">{title}</h3>
      <p className="text-muted-foreground mt-1 max-w-sm text-sm">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  )
}
