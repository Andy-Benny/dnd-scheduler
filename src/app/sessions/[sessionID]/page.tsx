"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

type SessionDetails = {
  id: string;
  campaign_id: string | null;
  poll_id: string | null;
  title: string | null;
  location: string | null;
  start_time_utc: string;
  duration_minutes: number | null;
  status: string | null;
  session_number: number | null;
  summary: string | null;
  created_at: string;
};

type CampaignSummary = {
  id: string;
  name: string;
  default_timezone: string | null;
  default_location: string | null;
};

type PollSummary = {
  id: string;
  title: string;
  status: "open" | "closed" | null;
};

export default function SessionDetailPage() {
  // Get the last segment of the URL as the session id
  const pathname = usePathname();
  const sessionId = (() => {
    if (!pathname) return undefined;
    const parts = pathname.split("/").filter(Boolean);
    return parts[parts.length - 1] || undefined;
  })();

  const [session, setSession] = useState<SessionDetails | null>(null);
  const [campaign, setCampaign] = useState<CampaignSummary | null>(null);
  const [poll, setPoll] = useState<PollSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const id = sessionId;

    if (!id) {
      setError("Missing session id in URL.");
      setLoading(false);
      return;
    }

    const fetchData = async () => {
      setLoading(true);
      setError(null);

      try {
        // ---- Fetch session ----
        const { data: sessionData, error: sessionError } = await supabase
          .from("sessions")
          .select(
            "id, campaign_id, poll_id, title, location, start_time_utc, duration_minutes, status, session_number, summary, created_at"
          )
          .eq("id", id)
          .maybeSingle();

        if (sessionError) {
          console.error("Error fetching session:", sessionError);
          throw new Error(sessionError.message || "Failed to load session");
        }

        if (!sessionData) {
          throw new Error("Session not found for this id.");
        }

        const typedSession = sessionData as SessionDetails;
        setSession(typedSession);

        // ---- Fetch campaign ----
        if (typedSession.campaign_id) {
          const { data: campaignData, error: campaignError } = await supabase
            .from("campaigns")
            .select("id, name, default_timezone, default_location")
            .eq("id", typedSession.campaign_id)
            .maybeSingle();

          if (campaignError) {
            console.error("Error fetching campaign for session:", campaignError);
          } else if (campaignData) {
            setCampaign(campaignData as CampaignSummary);
          }
        }

        // ---- Fetch originating poll ----
        if (typedSession.poll_id) {
          const { data: pollData, error: pollError } = await supabase
            .from("session_polls")
            .select("id, title, status")
            .eq("id", typedSession.poll_id)
            .maybeSingle();

          if (pollError) {
            console.error("Error fetching poll for session:", pollError);
          } else if (pollData) {
            setPoll(pollData as PollSummary);
          }
        }
      } catch (err: any) {
        setError(err?.message ?? "Failed to load session");
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [sessionId]);

  const formatDateTimeLocal = (isoString: string) => {
    const date = new Date(isoString);
    return date.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  const formatDuration = (minutes: number | null) => {
    if (!minutes) return null;
    const hours = minutes / 60;
    if (Number.isInteger(hours)) return `${hours}h`;
    return `${hours.toFixed(1)}h`;
  };

  // ICS helpers
  const toIcsDateTime = (date: Date) => {
    const iso = date.toISOString(); // YYYY-MM-DDTHH:mm:ss.sssZ
    const basic = iso.replace(/[-:]/g, "").split(".")[0]; // YYYYMMDDTHHmmssZ
    return basic;
  };

  const escapeIcsText = (value: string) => {
    return value
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r?\n/g, "\\n");
  };

  const handleDownloadIcs = () => {
    if (!session) return;

    const start = new Date(session.start_time_utc);
    if (Number.isNaN(start.getTime())) {
      console.error("Invalid session start_time_utc");
      return;
    }

    const dtStart = toIcsDateTime(start);

    let dtEnd: string | null = null;
    if (session.duration_minutes && session.duration_minutes > 0) {
      const end = new Date(
        start.getTime() + session.duration_minutes * 60 * 1000
      );
      dtEnd = toIcsDateTime(end);
    }

    const dtStamp = toIcsDateTime(new Date());

    const title =
      session.title ||
      (session.session_number
        ? `Session ${session.session_number}`
        : "D&D Session");

    const descriptionParts: string[] = [];
    if (campaign?.name) {
      descriptionParts.push(`Campaign: ${campaign.name}`);
    }
    if (session.summary) {
      descriptionParts.push("");
      descriptionParts.push(session.summary);
    }
    const description = descriptionParts.join("\n");

    const lines: string[] = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//DnD Scheduler//EN",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "BEGIN:VEVENT",
      `UID:${escapeIcsText(session.id)}@dnd-scheduler`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${dtStart}`,
    ];

    if (dtEnd) {
      lines.push(`DTEND:${dtEnd}`);
    }

    lines.push(`SUMMARY:${escapeIcsText(title)}`);

    if (description) {
      lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
    }

    if (session.location) {
      lines.push(`LOCATION:${escapeIcsText(session.location)}`);
    }

    lines.push("END:VEVENT");
    lines.push("END:VCALENDAR");

    const icsContent = lines.join("\r\n");
    const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    const safeTitle = title.replace(/\s+/g, "-").replace(/[^a-zA-Z0-9-_]/g, "");
    a.download = `${safeTitle || "session"}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl p-6 text-gray-100">
        <p>Loading session…</p>
      </main>
    );
  }

  if (error || !session) {
    return (
      <main className="mx-auto max-w-3xl p-6 space-y-3 text-gray-100">
        <h1 className="text-2xl font-bold">Session not found</h1>
        {error && <p className="text-sm text-red-400">{error}</p>}
        {campaign ? (
          <Link
            href={`/campaigns/${campaign.id}`}
            className="text-sm text-blue-400 underline"
          >
            Back to campaign
          </Link>
        ) : (
          <Link href="/campaigns" className="text-sm text-blue-400 underline">
            Back to campaigns
          </Link>
        )}
      </main>
    );
  }

  const durationLabel = formatDuration(session.duration_minutes);
  const title =
    session.title ||
    (session.session_number
      ? `Session ${session.session_number}`
      : "Session");

  return (
    <main className="mx-auto max-w-3xl p-6 space-y-6 text-gray-100">
      {/* Header / breadcrumb-ish */}
      <header className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold mb-1">{title}</h1>
            {campaign && (
              <p className="text-sm text-gray-300">
                Campaign:{" "}
                <Link
                  href={`/campaigns/${campaign.id}`}
                  className="text-blue-300 underline"
                >
                  {campaign.name}
                </Link>
              </p>
            )}
          </div>
          <div className="flex flex-col items-end gap-1 text-xs">
            <Link href="/campaigns" className="text-blue-400 underline">
              All campaigns
            </Link>
            {campaign && (
              <Link
                href={`/campaigns/${campaign.id}`}
                className="text-blue-400 underline"
              >
                Back to campaign
              </Link>
            )}
          </div>
        </div>

        <p className="text-xs text-gray-500">
          Created: {formatDateTimeLocal(session.created_at)}
        </p>
      </header>

      {/* Core session info */}
      <section className="rounded border border-gray-700 bg-gray-900 px-4 py-3 space-y-2">
        <p className="text-sm">
          <span className="font-medium">When: </span>
          {formatDateTimeLocal(session.start_time_utc)}
          {durationLabel && (
            <>
              {" "}
              • <span className="font-medium">Duration:</span> {durationLabel}
            </>
          )}
        </p>

        {session.location && (
          <p className="text-sm">
            <span className="font-medium">Location:</span> {session.location}
          </p>
        )}

        {session.status && (
          <p className="text-xs text-gray-300">
            Status:{" "}
            <span className="inline-flex items-center rounded bg-gray-800 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
              {session.status}
            </span>
          </p>
        )}

        {campaign && (campaign.default_timezone || campaign.default_location) && (
          <p className="text-xs text-gray-500">
            {campaign.default_timezone && (
              <span>Campaign timezone: {campaign.default_timezone}</span>
            )}
            {campaign.default_timezone && campaign.default_location && " • "}
            {campaign.default_location && (
              <span>Default location: {campaign.default_location}</span>
            )}
          </p>
        )}

        <div className="pt-2">
          <button
            type="button"
            onClick={handleDownloadIcs}
            className="rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Download calendar (.ics)
          </button>
        </div>
      </section>

      {/* Links to poll / campaign */}
      <section className="space-y-1 text-sm">
        {poll && (
          <p>
            Originating poll:{" "}
            <Link
              href={`/campaigns/${campaign?.id ?? session.campaign_id}/polls/${poll.id}`}
              className="text-blue-300 underline"
            >
              {poll.title}
            </Link>{" "}
            <span className="text-xs text-gray-400">
              ({poll.status === "closed" ? "closed" : "open"})
            </span>
          </p>
        )}
        {!poll && session.poll_id && (
          <p className="text-xs text-gray-500">
            This session was created from a poll (ID {session.poll_id}), but the
            poll could not be loaded.
          </p>
        )}
      </section>

      {/* Summary / recap */}
      <section className="border-t border-gray-800 pt-4 space-y-2">
        <h2 className="text-lg font-semibold">Session notes</h2>
        {session.summary ? (
          <div className="rounded border border-gray-700 bg-gray-900 px-3 py-2 text-sm whitespace-pre-wrap">
            {session.summary}
          </div>
        ) : (
          <p className="text-sm text-gray-400">
            No notes have been added for this session yet. In the future, this
            is where you can store a recap, key events, loot, and XP.
          </p>
        )}
      </section>
    </main>
  );
}
