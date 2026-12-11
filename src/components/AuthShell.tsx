import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BRAND } from "@/lib/brand";

type Props = {
  subtitle?: string;
  footer?: ReactNode;
  children: ReactNode;
};

/** Unified centered authentication shell implementing Rava visual identity §12.15 using auth-* tokens. */
export function AuthShell({ subtitle = BRAND.tagline, footer, children }: Props) {
  return (
    <main className="login-shell">
      <div className="auth-theme-corner">
        <ThemeToggle />
      </div>
      <div className="login-card">
        <header className="login-brand">
          <span className="auth-logo">
            <Logo size={56} />
          </span>
          <h1 className="auth-title" dir="ltr">{BRAND.name}</h1>
          {subtitle && <p className="auth-subtitle">{subtitle}</p>}
        </header>
        {children}
        <footer className="auth-footer">
          {footer && <div className="auth-footer-links">{footer}</div>}
          <span className="auth-holding" dir="ltr">Rava Holding</span>
        </footer>
      </div>
    </main>
  );
}
