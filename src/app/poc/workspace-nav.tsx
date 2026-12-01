"use client";

import {
  Building2,
  HandCoins,
  LayoutDashboard,
  MessageCircleMore,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

const TABS = [
  { href: "/poc", label: "Dashboard", short: "Home", Icon: LayoutDashboard },
  { href: "/poc/admins", label: "Admins", Icon: Building2 },
  { href: "/poc/giving", label: "Giving", Icon: HandCoins },
  { href: "/poc/giving/upload", label: "Upload", Icon: Upload },
  { href: "/poc/messages", label: "Messages", Icon: MessageCircleMore },
] as const;

function matches(pathname: string, href: string): boolean {
  return href === "/poc"
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

/** Only the most specific tab lights up: /poc/giving/upload is Upload, not Giving too. */
function isActive(pathname: string, href: string): boolean {
  if (!matches(pathname, href)) return false;
  return !TABS.some(
    (tab) => tab.href.length > href.length && matches(pathname, tab.href),
  );
}

export function WorkspaceNav({ mobile = false }: { mobile?: boolean }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const from = searchParams.get("from");
  const to = searchParams.get("to");

  const hrefFor = (href: string) => {
    if (!from && !to) return href;
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    return `${href}?${params.toString()}`;
  };

  if (mobile) {
    return (
      <nav
        aria-label="Workspace sections"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-surface/95 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-8px_30px_rgba(17,24,39,0.08)] backdrop-blur lg:hidden"
      >
        <div className="mx-auto flex max-w-xl overflow-x-auto [scrollbar-width:none]">
          {TABS.map((tab) => {
            const { href, label, Icon } = tab;
            const shortLabel = "short" in tab ? tab.short : label;
            const active = isActive(pathname, href);
            return (
              <Link
                key={href}
                href={hrefFor(href)}
                prefetch
                aria-current={active ? "page" : undefined}
                className={
                  "flex min-h-14 min-w-[62px] flex-[1_0_auto] flex-col px-2 items-center justify-center gap-1 text-[11px] font-semibold transition-colors " +
                  (active
                    ? "text-brand"
                    : "text-muted-foreground hover:text-foreground")
                }
              >
                <span
                  className={
                    "grid h-7 w-10 place-items-center rounded-full transition-colors " +
                    (active ? "bg-accent/25" : "bg-transparent")
                  }
                >
                  <Icon className="h-[18px] w-[18px]" aria-hidden />
                </span>
                <span className="whitespace-nowrap">{shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    );
  }

  return (
    <nav
      aria-label="Workspace sections"
      className="hidden items-stretch self-stretch lg:flex"
    >
      {TABS.map(({ href, label, Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={hrefFor(href)}
            prefetch
            aria-current={active ? "page" : undefined}
            className={
              "relative flex min-h-16 items-center gap-2 whitespace-nowrap px-3 text-sm font-semibold transition-colors xl:px-4 " +
              (active
                ? "text-[#073b4c] font-bold"
                : "text-[#607789] font-medium hover:text-[#073b4c]")
            }
          >
            <Icon className="h-4 w-4" aria-hidden />
            {label}
            {active && (
              <span className="absolute inset-x-3 bottom-0 h-[3px] rounded-full bg-[#16b89a] xl:inset-x-4" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
