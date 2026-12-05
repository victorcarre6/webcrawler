import cn from "classnames";
import type { ButtonHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

type BadgeStatus = "healthy" | "degraded" | "down";

// la forme du point double la couleur : rond, carré, losange
const badgeContent: Record<BadgeStatus, { label: string; classes: string; dot: string }> = {
  healthy: { label: "En ligne", classes: "bg-success/15 text-success", dot: "rounded-full" },
  degraded: { label: "Dégradé", classes: "bg-warning/15 text-warning", dot: "rounded-[1px]" },
  down: { label: "Hors ligne", classes: "bg-error/15 text-error", dot: "rotate-45 rounded-[1px]" },
};

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-2xl border [border-color:var(--glass-edge)] [background:var(--glass-sheen),var(--glass-bg)] shadow-[var(--glass-inset)]", className)}>
      {children}
    </div>
  );
}

export function Badge({ status, label }: { status: BadgeStatus; label?: string }) {
  const content = badgeContent[status];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        content.classes,
      )}
    >
      <span className={cn("size-1.5 bg-current", content.dot)} aria-hidden="true" />
      {label ?? content.label}
    </span>
  );
}

export function Button({
  className,
  children,
  variant = "default",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "default" | "brand" }) {
  return (
    <button
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition disabled:opacity-50",
        variant === "brand"
          ? "border-brand bg-brand text-brand-foreground enabled:hover:bg-brand enabled:hover:opacity-90"
          : "",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "h-9 rounded-lg border px-2 py-0 text-sm text-foreground",
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex items-center gap-2 text-xs text-muted-foreground">
      {label}
      {children}
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-muted p-8 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}
