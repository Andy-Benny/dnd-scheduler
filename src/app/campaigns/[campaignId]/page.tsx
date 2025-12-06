"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

type Campaign = {
  id: string;
  name: string;
  description: string | null;
  default_timezone: string | null;
  default_location: string | null;
  created_at: string;
};

type PollStatus = "open" | "closed" | null;

type Poll = {
  id: string;
  title: string;
  status: PollStatus;
  created_at: string;
};

type Session = {
  id: string;
  title: string | null;
  start_time_utc: string;
  duration_minutes: number | null;
  status: string | null;
  poll_id: string | null;
};

export default function CampaignDetailPage() {
  const params = useParams<{ campaignId: string }>();
  const campaignId = params?.campaignId;

  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!campaignId) return;

    const fetchData = async () => {
      setLoading(true);
      setError(null);

      try {
        // Campaign
        const { data: campaignData, error: campaignError } = await supabase
          .from("campaigns")
          .select(
            "id, name, description, default_timezone, default_location, created_at"
          )
          .eq("id", campaignId)
          .single();

        if (campaignError) {
          console.error("Error fetching campaign:", campaignError);
          throw new Error(campaignError.message || "Failed to load campaign");
        }

        setCampaign(campaignData as Campaign);

        // Polls
        const { data: pollsData, error: pollsError } = await supabase
          .from("session_polls")
          .select("id, title, status, created_at")
          .eq("campaign_id", campaignId)
          .order("created_at", { ascending: false });

        if (pollsError) {
          console.error("Error fetching polls:", pollsError);
          throw new Error(pollsError.message || "Failed to load polls");
        }

        setPolls((pollsData || []) as Poll[]);

        // Sessions
        const { data: sessionsData, error: sessionsError } = await supabase
          .from("sessions")
          .select(
            "id, title, start_time_utc, duration_minutes, status, poll_id"
          )
          .eq("campaign_id", campaignId)
          .order("start_time_utc", { ascending: false });

        if (sessionsError) {
          console.error("Error fetching sessions:", sessionsError);
          throw new Error(sessionsError.message || "Failed to load sessions");
        }

        setSessions((sessionsData || []) as Session[]);
      } catch (err: any) {
        setError(err?.message ?? "Failed to load campaign");
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [campaignId]);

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

  if (loading) {
    return (
      <main className="mx-auto max-w-4xl p-6 text-gray-100">
        <p>Loading campaign…</p>
      </main>
    );
  }

  if (error || !campaign) {
    return (
      <main className="mx-auto max-w-4xl p-6 space-y-3 text-gray-100">
        <h1 className="text-2xl font-bold">Campaign not found</h1>
        {error && <p className="text-sm text-red-400">{error}</p>}
        <Link href="/campaigns" className="text-sm text-blue-400 underline">
          Back to campaigns
        </Link>
      </main>
    );
  }

  const openPolls = polls.filter((p) => p.status === "open");
  const closedPolls = polls.filter((p) => p.status === "closed");

  const upcomingSessions = sessions
    .filter(
      (s) => new Date(s.start_time_utc).getTime() >= new Date().getTime()
    )
    .sort(
      (a, b) =>
        new Date(a.start_time_utc).getTime() -
        new Date(b.start_time_utc).getTime()
    );

  const pastSessions = sessions
    .filter(
      (s) => new Date(s.start_time_utc).getTime() < new Date().getTime()
    )
    .sort(
      (a, b) =>
        new Date(b.start_time_utc).getTime() -
        new Date(a.start_time_utc).getTime()
    );

  const nextSession = upcomingSessions[0] || null;

  // For the Sessions list, always show all sessions sorted newest → oldest
  const allSessionsSorted = [...sessions].sort(
    (a, b) =>
      new Date(b.start_time_utc).getTime() -
      new Date(a.start_time_utc).getTime()
  );

  return (
    <main className="mx-auto max-w-4xl p-6 space-y-8 text-gray-100">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold mb-1">{campaign.name}</h1>
          {campaign.description && (
            <p className="text-sm text-gray-200">{campaign.description}</p>
          )}
          <p className="mt-1 text-xs text-gray-500">
            Created: {formatDateTimeLocal(campaign.created_at)}
          </p>
          {(campaign.default_timezone || campaign.default_location) && (
            <p className="mt-1 text-xs text-gray-500">
              {campaign.default_timezone && (
                <span>Timezone: {campaign.default_timezone}</span>
              )}
              {campaign.default_timezone && campaign.default_location && " • "}
              {campaign.default_location && (
                <span>Location: {campaign.default_location}</span>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-col items-end gap-2">
          <Link href="/campaigns" className="text-xs text-blue-400 underline">
            All campaigns
          </Link>
          <Link
            href={`/campaigns/${campaign.id}/polls/new`}
            className="rounded bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500"
          >
            Create scheduling poll
          </Link>
        </div>
      </header>

      {/* Next session */}
      {nextSession && (
        <section className="rounded border border-emerald-700 bg-emerald-950/40 px-4 py-3 space-y-1">
          <h2 className="text-sm font-semibold text-emerald-300">
            Next session
          </h2>
          <p className="text-sm">
            {formatDateTimeLocal(nextSession.start_time_utc)}
            {nextSession.duration_minutes && (
              <>
                {" "}
                • Duration: {formatDuration(nextSession.duration_minutes)}
              </>
            )}
          </p>
          <p className="text-xs text-gray-300">
            Title: {nextSession.title || "Session"}
          </p>
          {nextSession.status && (
            <p className="text-xs text-gray-300">
              STATUS: {nextSession.status.toUpperCase()}
            </p>
          )}
          <div className="pt-1 space-y-1">
            {nextSession.poll_id && (
              <Link
                href={`/campaigns/${campaign.id}/polls/${nextSession.poll_id}`}
                className="block text-xs text-emerald-200 underline"
              >
                View originating poll
              </Link>
            )}
            <Link
              href={`/sessions/${nextSession.id}`}
              className="block text-xs text-emerald-200 underline"
            >
              View session details
            </Link>
          </div>
        </section>
      )}

      {/* Polls */}
      <section>
        <h2 className="text-xl font-semibold mb-2">Scheduling polls</h2>

        {polls.length === 0 ? (
          <p className="text-sm text-gray-400">
            No polls yet.{" "}
            <Link
              href={`/campaigns/${campaign.id}/polls/new`}
              className="text-blue-400 underline"
            >
              Create the first poll.
            </Link>
          </p>
        ) : (
          <div className="space-y-4">
            {openPolls.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-green-400 mb-1">
                  Open polls
                </h3>
                <ul className="space-y-2">
                  {openPolls.map((poll) => (
                    <li
                      key={poll.id}
                      className="flex items-start justify-between gap-3 rounded border border-gray-700 bg-gray-900 px-3 py-2 text-sm"
                    >
                      <div>
                        <Link
                          href={`/campaigns/${campaign.id}/polls/${poll.id}`}
                          className="font-medium text-blue-300 hover:underline"
                        >
                          {poll.title}
                        </Link>
                        <p className="text-xs text-gray-500">
                          Created: {formatDateTimeLocal(poll.created_at)}
                        </p>
                      </div>
                      <span className="mt-1 rounded bg-green-900/60 px-2 py-0.5 text-xs font-medium text-green-300">
                        Open
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {closedPolls.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-gray-300 mb-1">
                  Closed polls
                </h3>
                <ul className="space-y-2">
                  {closedPolls.map((poll) => (
                    <li
                      key={poll.id}
                      className="flex items-start justify-between gap-3 rounded border border-gray-700 bg-gray-900 px-3 py-2 text-sm"
                    >
                      <div>
                        <Link
                          href={`/campaigns/${campaign.id}/polls/${poll.id}`}
                          className="font-medium text-blue-300 hover:underline"
                        >
                          {poll.title}
                        </Link>
                        <p className="text-xs text-gray-500">
                          Created: {formatDateTimeLocal(poll.created_at)}
                        </p>
                      </div>
                      <span className="mt-1 rounded bg-gray-800 px-2 py-0.5 text-xs font-medium text-gray-300">
                        Closed
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Sessions */}
      <section className="pb-8">
        <h2 className="text-xl font-semibold mb-2">Sessions</h2>

        {sessions.length === 0 ? (
          <p className="text-sm text-gray-400">
            No confirmed sessions yet. Once you confirm a time from a poll, it
            will appear here.
          </p>
        ) : (
          <ul className="space-y-2">
            {allSessionsSorted.map((s) => {
              const isUpcoming =
                new Date(s.start_time_utc).getTime() >=
                new Date().getTime();

              return (
                <li
                  key={s.id}
                  className="rounded border border-gray-700 bg-gray-900 px-3 py-2 text-sm"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-medium">
                        <Link
                          href={`/sessions/${s.id}`}
                          className="text-blue-300 hover:underline"
                        >
                          {s.title || "Session"}
                        </Link>
                      </div>
                      <p className="text-xs text-gray-500">
                        {formatDateTimeLocal(s.start_time_utc)}
                        {s.duration_minutes && (
                          <>
                            {" "}
                            • Duration: {formatDuration(s.duration_minutes)}
                          </>
                        )}
                      </p>
                      {s.status && (
                        <p className="mt-0.5 text-xs text-gray-500">
                          Status: {s.status}
                        </p>
                      )}
                      {s.poll_id && (
                        <Link
                          href={`/campaigns/${campaign.id}/polls/${s.poll_id}`}
                          className="mt-1 inline-block text-xs text-blue-400 underline"
                        >
                          View originating poll
                        </Link>
                      )}
                    </div>
                    <span
                      className={`mt-1 rounded px-2 py-0.5 text-[11px] font-medium ${
                        isUpcoming
                          ? "bg-emerald-900/60 text-emerald-300"
                          : "bg-gray-800 text-gray-300"
                      }`}
                    >
                      {isUpcoming ? "Upcoming" : "Past"}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </main>
  );
}
