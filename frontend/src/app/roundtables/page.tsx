"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Trash2,
  TrendingDown,
  TrendingUp,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Clock,
  Swords,
  UserRound,
} from "lucide-react";
import { deleteSession, getProfile, listSessions } from "@/lib/api";
import type { SessionSummaryResponse, UserProfileResponse } from "@/lib/types";
import {
  cn,
  formatDcsDelta,
  formatDomain,
  formatLeaning,
  formatShortDate,
} from "@/lib/utils";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export default function DashboardPage() {
  const [sessions, setSessions] = React.useState<SessionSummaryResponse[]>([]);
  const [profile, setProfile] = React.useState<UserProfileResponse | null>(
    null
  );
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(
    null
  );
  const [deletingId, setDeletingId] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sessList, prof] = await Promise.all([
        listSessions(),
        getProfile().catch(() => null),
      ]);
      setSessions(sessList);
      setProfile(prof);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load roundtables."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await deleteSession(id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete roundtable."
      );
    } finally {
      setDeletingId(null);
    }
  };

  // Aggregate Decisional Conflict insights
  const auditedSessions = sessions.filter(
    (s) => s.post_dcs_score !== null && s.post_dcs_score !== undefined
  );
  const deltas = auditedSessions
    .map((s) => s.dcs_delta)
    .filter((d): d is number => typeof d === "number");
  const avgDelta =
    deltas.length > 0
      ? Math.round(
          (deltas.reduce((acc, n) => acc + n, 0) / deltas.length) * 10
        ) / 10
      : null;

  const optionCEvaluated = auditedSessions.filter(
    (s) => typeof s.option_c_expanded_choice === "boolean"
  );
  const optionCExpandedCount = optionCEvaluated.filter(
    (s) => s.option_c_expanded_choice === true
  ).length;
  const optionCRate =
    optionCEvaluated.length > 0
      ? Math.round((optionCExpandedCount / optionCEvaluated.length) * 100)
      : null;

  const lifeStoryEmpty = profile !== null && !profile.life_story?.trim();

  return (
    <AppShell>
      <div className="space-y-8 pb-12">
        {/* Ultra-Clean Action-Focused Hero */}
        <section className="flex flex-col justify-between gap-6 border-b border-[#E5E0D5] pb-8 md:flex-row md:items-end">
          <div className="max-w-2xl space-y-2.5">
            <h1 className="font-serif text-3xl font-medium tracking-[-0.02em] text-[#1A1916] sm:text-4xl leading-[1.15]">
              Convene Your Future Selves
            </h1>
            <p className="text-sm leading-relaxed text-[#4A4740] sm:text-[15px]">
              Weigh{" "}
              <span className="font-medium text-[#2B4C7E]">Path A</span> vs.{" "}
              <span className="font-medium text-[#B4533C]">Path B</span>,
              uncover a novel{" "}
              <span className="font-medium text-[#2F6F5E]">Option C</span>, and
              hear all three future selves debate their real trade-offs at one
              table.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Button size="lg" asChild>
              <Link href="/new">
                Start a 3-Way Roundtable
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>

            <Link
              href="/profile"
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors",
                lifeStoryEmpty
                  ? "border border-[#E6CE9E] bg-[#FBF4E8] text-[#8A5A16] hover:bg-[#F5E8CE]"
                  : "text-[#6E6A60] hover:bg-[#F2EFE8] hover:text-[#1A1916]"
              )}
            >
              <UserRound className="h-3.5 w-3.5" />
              {lifeStoryEmpty
                ? "Edit About Me · add life story"
                : "Edit About Me"}
            </Link>
          </div>
        </section>

        {/* Compact Insights Strip (only when sessions exist) */}
        {sessions.length > 0 && (
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="p-4 space-y-0.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E6A60]">
                  Roundtables
                </div>
                <div className="font-mono text-2xl font-semibold text-[#1A1916]">
                  {sessions.length}
                </div>
                <p className="text-xs text-[#6E6A60]">
                  Decisions explored
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-0.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E6A60]">
                  Audited
                </div>
                <div className="font-mono text-2xl font-semibold text-[#1A1916]">
                  {auditedSessions.length}
                  <span className="text-sm font-normal text-[#8B8579]">
                    {" "}
                    / {sessions.length}
                  </span>
                </div>
                <p className="text-xs text-[#6E6A60]">
                  Pre &amp; post clarity logged
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-0.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E6A60]">
                  Mean Conflict Shift
                </div>
                <div
                  className={cn(
                    "flex items-center gap-1.5 font-mono text-2xl font-semibold",
                    avgDelta === null
                      ? "text-[#8B8579]"
                      : avgDelta < 0
                        ? "text-[#2F6F5E]"
                        : "text-[#9A671F]"
                  )}
                >
                  {avgDelta !== null && avgDelta < 0 && (
                    <TrendingDown className="h-5 w-5" />
                  )}
                  {avgDelta !== null && avgDelta > 0 && (
                    <TrendingUp className="h-5 w-5" />
                  )}
                  <span>{formatDcsDelta(avgDelta)}</span>
                </div>
                <p className="text-xs text-[#6E6A60]">
                  {avgDelta === null
                    ? "Wrap up a session to track"
                    : avgDelta < 0
                      ? "Average conflict reduced"
                      : "Average tension change"}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-0.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E6A60]">
                  Option C Expansion
                </div>
                <div className="flex items-center gap-1.5 font-mono text-2xl font-semibold text-[#2F6F5E]">
                  <Sparkles className="h-4 w-4" />
                  <span>{optionCRate !== null ? `${optionCRate}%` : "—"}</span>
                </div>
                <p className="text-xs text-[#6E6A60]">
                  {optionCRate !== null
                    ? `${optionCExpandedCount} of ${optionCEvaluated.length} expanded choices`
                    : "Novel 3rd-path impact"}
                </p>
              </CardContent>
            </Card>
          </section>
        )}

        {/* Error notice */}
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-[#E8C5BC] bg-[#FAF0ED] px-4 py-3 text-xs text-[#B4533C]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Past Roundtables List */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-xl font-medium text-[#1A1916]">
              Past Roundtables
            </h2>
            {sessions.length > 0 && (
              <span className="font-mono text-xs text-[#6E6A60]">
                {sessions.length} session{sessions.length === 1 ? "" : "s"}
              </span>
            )}
          </div>

          {loading ? (
            <div className="grid gap-4 md:grid-cols-2">
              {[1, 2].map((n) => (
                <div
                  key={n}
                  className="h-52 animate-pulse rounded-2xl border border-[#E5E0D5] bg-white/70 p-5"
                />
              ))}
            </div>
          ) : sessions.length === 0 ? (
            <div className="rounded-2xl border border-[#E5E0D5] bg-white p-8 sm:p-10 text-center space-y-5">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#E5E0D5] bg-[#FAF8F4] text-[#2F6F5E]">
                <Swords className="h-5 w-5" />
              </div>
              <div className="mx-auto max-w-md space-y-1.5">
                <h3 className="font-serif text-2xl font-medium text-[#1A1916]">
                  No roundtables yet
                </h3>
                <p className="text-sm leading-relaxed text-[#6E6A60]">
                  Enter a decision and two competing options. In moments, your
                  three future selves will sit down at the table ready to
                  challenge each other&apos;s blind spots.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <Button size="lg" asChild>
                  <Link href="/new">
                    Start a 3-Way Roundtable
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button variant="outline" asChild>
                  <Link href="/profile">Edit About Me</Link>
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {sessions.map((s) => {
                const isAudited =
                  s.status === "audited" || s.post_dcs_score !== null;
                const isErr = s.status === "error";
                const confirming = confirmDeleteId === s.id;

                return (
                  <Card
                    key={s.id}
                    className="group flex flex-col justify-between transition-all hover:border-[#CFC8BA] hover:shadow-[0_6px_20px_rgba(26,25,22,0.05)]"
                  >
                    <CardContent className="p-5 space-y-4">
                      {/* Meta strip */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px]"
                          >
                            T + {s.horizon_years}Y
                          </Badge>
                          <Badge variant="secondary" className="text-[10px]">
                            {formatDomain(s.domain)}
                          </Badge>
                          {isAudited ? (
                            <Badge variant="pathC" className="text-[10px]">
                              <CheckCircle2 className="h-3 w-3" />
                              Audited
                            </Badge>
                          ) : isErr ? (
                            <Badge
                              variant="destructive"
                              className="text-[10px]"
                            >
                              <AlertCircle className="h-3 w-3" />
                              Needs Retry
                            </Badge>
                          ) : null}
                        </div>
                        <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-[#8B8579]">
                          <Clock className="h-3 w-3" />
                          {formatShortDate(s.created_at)}
                        </span>
                      </div>

                      {/* Title */}
                      <Link
                        href={`/session/${s.id}`}
                        className="block group-hover:underline decoration-[#CFC8BA] underline-offset-4"
                      >
                        <h3 className="font-serif text-xl font-medium leading-snug text-[#1A1916]">
                          {s.title}
                        </h3>
                      </Link>

                      {/* 3 Paths Summary */}
                      <div className="space-y-1.5 rounded-xl border border-[#EFEBE2] bg-[#FAF8F4] p-3 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[#2B4C7E]" />
                          <span className="font-mono text-[10px] font-semibold text-[#2B4C7E] shrink-0">
                            A
                          </span>
                          <span className="truncate text-[#2C2A26]">
                            {s.option_a_title}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[#B4533C]" />
                          <span className="font-mono text-[10px] font-semibold text-[#B4533C] shrink-0">
                            B
                          </span>
                          <span className="truncate text-[#2C2A26]">
                            {s.option_b_title}
                          </span>
                        </div>
                        {s.option_c_title && (
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="h-2 w-2 shrink-0 rounded-full bg-[#2F6F5E]" />
                            <span className="font-mono text-[10px] font-semibold text-[#2F6F5E] shrink-0">
                              C
                            </span>
                            <span className="truncate text-[#2C2A26]">
                              {s.option_c_title}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Leaning / Audit Summary when audited */}
                      {isAudited && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1.5 text-[#4A4740]">
                            <span className="font-mono text-[10px] uppercase text-[#8B8579]">
                              Shift:
                            </span>
                            <span>{formatLeaning(s.pre_leaning)}</span>
                            <ArrowRight className="h-3 w-3 text-[#8B8579]" />
                            <span className="font-semibold text-[#1A1916]">
                              {formatLeaning(s.post_leaning)}
                            </span>
                          </div>
                          {s.dcs_delta !== null && (
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold",
                                s.dcs_delta < 0
                                  ? "bg-[#EDF5F2] text-[#2F6F5E]"
                                  : s.dcs_delta > 0
                                    ? "bg-[#FBF4E8] text-[#9A671F]"
                                    : "bg-[#F2EFE8] text-[#6E6A60]"
                              )}
                            >
                              DCS {formatDcsDelta(s.dcs_delta)}
                            </span>
                          )}
                        </div>
                      )}
                    </CardContent>

                    {/* Footer actions */}
                    <div className="flex items-center justify-between gap-2 border-t border-[#EFEBE2] bg-[#FAF8F4]/60 px-5 py-3">
                      {confirming ? (
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-[#B4533C]">
                            Delete permanently?
                          </span>
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            className="h-7 px-2.5 text-xs"
                            disabled={deletingId === s.id}
                            onClick={() => handleDelete(s.id)}
                          >
                            {deletingId === s.id ? "Deleting..." : "Confirm"}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs text-[#8B8579] hover:text-[#B4533C]"
                          onClick={() => setConfirmDeleteId(s.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </Button>
                      )}

                      <Button size="sm" asChild>
                        <Link href={`/session/${s.id}`}>
                          Open Roundtable
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
