"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  MessageCircle,
  Compass,
  Plus,
  Settings2,
  UserRound,
  WifiOff,
  RefreshCw,
} from "lucide-react";
import { getHealth } from "@/lib/api";
import type { HealthResponse, SettingsResponse } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ProviderSettingsDialog } from "@/components/ProviderSettingsDialog";

interface AppShellProps {
  children: React.ReactNode;
  fullWidth?: boolean;
  onSettingsUpdated?: (settings: SettingsResponse) => void;
}

function formatAntigravityModelShort(model: string | undefined): string {
  const m = (model || "gemini-helium").trim().toLowerCase();
  if (m === "gemini-helium" || m.includes("helium")) return "Helium";
  if (m === "gemini-4-neon" || m.includes("neon")) return "Neon";
  if (m === "gemini-4-carbon" || m.includes("carbon")) return "Carbon";
  if (m === "gemini-4-hydrogen" || m.includes("hydrogen")) return "Hydrogen";
  return model?.trim() || "Helium";
}

function providerSummaryLabel(health: HealthResponse | null): string {
  if (!health?.runtime) return "Runtime";
  const r = health.runtime;
  switch (r.llm_provider) {
    case "antigravity_cli":
      return `Antigravity · ${formatAntigravityModelShort(r.antigravity_model)}`;
    case "gemini_cli":
      return "Gemini CLI · $0";
    case "ollama":
      return `Ollama · ${r.ollama_model || "local"}`;
    case "gemini":
      return `Gemini · ${r.gemini_model || "API"}`;
    case "anthropic":
      return `Claude · ${r.anthropic_model || "API"}`;
    default:
      return r.llm_provider;
  }
}

function isActiveProviderReady(health: HealthResponse | null): boolean {
  if (!health) return false;
  const llm = health.diagnostics?.llm ?? {};
  switch (health.runtime?.llm_provider) {
    case "antigravity_cli":
      return Boolean(llm.antigravity_cli_available);
    case "gemini_cli":
      return Boolean(llm.gemini_cli_available);
    case "ollama":
      return Boolean(llm.ollama_reachable || llm.ollama_available);
    case "gemini":
      return Boolean(llm.gemini_api_configured);
    case "anthropic":
      return Boolean(llm.anthropic_api_configured);
    default:
      return true;
  }
}

export function AppShell({
  children,
  fullWidth = false,
  onSettingsUpdated,
}: AppShellProps) {
  const pathname = usePathname();
  const [health, setHealth] = React.useState<HealthResponse | null>(null);
  const [offline, setOffline] = React.useState(false);
  const [checking, setChecking] = React.useState(false);
  const [settingsOpen, setSettingsOpen] = React.useState(false);

  const checkHealth = React.useCallback(async () => {
    setChecking(true);
    try {
      const res = await getHealth();
      setHealth(res);
      setOffline(false);
    } catch {
      setOffline(true);
    } finally {
      setChecking(false);
    }
  }, []);

  React.useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  const navItems = [
    { href: "/", label: "Chat", icon: MessageCircle },
    { href: "/roundtables", label: "Roundtables", icon: BookOpen },
    { href: "/new", label: "+ New Roundtable", icon: Plus },
    { href: "/profile", label: "About Me", icon: UserRound },
  ];

  const ready = isActiveProviderReady(health);

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F6F1] text-[#1A1916]">
      <header className="sticky top-0 z-40 border-b border-[#E5E0D5] bg-[#F8F6F1]/92 backdrop-blur-md">
        <div
          className={cn(
            "mx-auto flex h-14 items-center justify-between gap-4 px-4 sm:px-6",
            fullWidth ? "max-w-[1640px]" : "max-w-6xl"
          )}
        >
          {/* Brand */}
          <Link
            href="/"
            className="flex items-center gap-2.5 group focus:outline-none"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D8D1C4] bg-white shadow-[0_1px_2px_rgba(26,25,22,0.04)] transition-colors group-hover:border-[#1A1916]/40">
              <svg
                viewBox="0 0 24 24"
                className="h-4.5 w-4.5"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M12 20V12"
                  stroke="#1A1916"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
                <path
                  d="M12 12L5.5 6"
                  stroke="#2B4C7E"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
                <path
                  d="M12 12V4.5"
                  stroke="#2F6F5E"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
                <path
                  d="M12 12L18.5 6"
                  stroke="#B4533C"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
                <circle cx="5.5" cy="6" r="1.6" fill="#2B4C7E" />
                <circle cx="12" cy="4.5" r="1.6" fill="#2F6F5E" />
                <circle cx="18.5" cy="6" r="1.6" fill="#B4533C" />
              </svg>
            </span>
            <div className="flex flex-col">
              <span className="font-serif text-lg font-medium leading-none tracking-[-0.02em] text-[#1A1916]">
                lifepaths
              </span>
              <span className="hidden sm:inline-block font-mono text-[9px] uppercase tracking-[0.14em] text-[#6E6A60] mt-0.5">
                Future Self Studio
              </span>
            </div>
          </Link>

          {/* Navigation */}
          <nav className="flex items-center gap-1 rounded-lg border border-[#E5E0D5] bg-[#F2EFE8]/80 p-0.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  aria-label={item.label}
                  href={item.href}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all",
                    active
                      ? "bg-white text-[#1A1916] shadow-[0_1px_2px_rgba(26,25,22,0.06)]"
                      : "text-[#6E6A60] hover:text-[#1A1916]"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{item.label}</span>
                </Link>
              );
            })}
            {pathname.startsWith("/session/") && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-medium text-[#1A1916] shadow-[0_1px_2px_rgba(26,25,22,0.06)]">
                <Compass className="h-3.5 w-3.5 text-[#2F6F5E]" />
                <span className="hidden sm:inline">Studio</span>
              </span>
            )}
          </nav>

          {/* Runtime Settings Trigger */}
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="inline-flex items-center gap-2 rounded-full border border-[#E5E0D5] bg-white px-3 py-1.5 text-xs font-medium text-[#1A1916] shadow-[0_1px_2px_rgba(26,25,22,0.03)] transition-colors hover:border-[#CFC8BA] hover:bg-[#FAF8F4] cursor-pointer"
            title="Configure LLM, Voice Cloning, and Avatar Runtime"
          >
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                offline
                  ? "bg-[#B4533C]"
                  : ready
                    ? "bg-[#2F6F5E]"
                    : "bg-[#9A671F]"
              )}
            />
            <span className="hidden md:inline font-mono text-[11px] text-[#4A4740]">
              {offline ? "Backend Offline" : providerSummaryLabel(health)}
            </span>
            <Settings2 className="h-3.5 w-3.5 text-[#6E6A60]" />
          </button>
        </div>
      </header>

      {offline && (
        <div className="border-b border-[#E6CE9E] bg-[#FBF4E8]">
          <div
            className={cn(
              "mx-auto flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-[#7D5216] sm:px-6",
              fullWidth ? "max-w-[1640px]" : "max-w-6xl"
            )}
          >
            <div className="flex items-center gap-2">
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              <span>
                Backend API is not responding yet. Start it locally with{" "}
                <code className="rounded bg-[#F2E5CC] px-1.5 py-0.5 font-mono text-[11px]">
                  ./scripts/dev.sh
                </code>{" "}
                on port 8000.
              </span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 border-[#E6CE9E] bg-white/80 text-xs text-[#7D5216]"
              onClick={checkHealth}
              disabled={checking}
            >
              <RefreshCw
                className={cn("h-3 w-3", checking && "animate-spin")}
              />
              Retry
            </Button>
          </div>
        </div>
      )}

      <main
        className={cn(
          "mx-auto w-full flex-1 px-4 py-6 sm:px-6",
          fullWidth ? "max-w-[1640px]" : "max-w-6xl"
        )}
      >
        {children}
      </main>

      <ProviderSettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        initialSettings={health}
        onSettingsSaved={(updated) => {
          setHealth((prev) => ({
            status: prev?.status ?? "ok",
            runtime: updated.runtime,
            diagnostics: updated.diagnostics,
          }));
          setOffline(false);
          onSettingsUpdated?.(updated);
        }}
      />
    </div>
  );
}
