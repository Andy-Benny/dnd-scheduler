"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import { fromZonedTime } from "date-fns-tz";

type NewWindow = {
  id: number;
  start: Date | null;
  end: Date | null;
};

const DEFAULT_DURATION_HOURS = 3;

function convertLocalToUtc(date: Date, timezone: string): Date {
  // Interpret `date` as local time in `timezone` and convert to UTC
  return fromZonedTime(date, timezone) as Date;
}

export default function CreatePollPage() {
  const router = useRouter();
  const params = useParams<{ campaignId: string }>();

  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [durationHours, setDurationHours] = useState(DEFAULT_DURATION_HOURS);
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone
  );
  const [windows, setWindows] = useState<NewWindow[]>([
    { id: 1, start: null, end: null },
  ]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addWindow = () => {
    setWindows((prev) => [
      ...prev,
      {
        id: prev.length ? prev[prev.length - 1].id + 1 : 1,
        start: null,
        end: null,
      },
    ]);
  };

  const removeWindow = (id: number) => {
    setWindows((prev) => prev.filter((w) => w.id !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const campaignId = params.campaignId;
      if (!campaignId) {
        throw new Error("Missing campaign id in URL.");
      }

      if (!title.trim()) throw new Error("Please enter a title.");

      const filledWindows = windows.filter((w) => w.start && w.end);
      if (!filledWindows.length) {
        throw new Error("Please add at least one time window.");
      }

      const gameDurationMinutes = durationHours * 60;

      // for now we don't require auth; we'll wire this up later
      const { data: pollData, error: pollError } = await supabase
        .from("session_polls")
        .insert({
          campaign_id: campaignId,
          title,
          location,
          status: "open",
          game_duration_minutes: gameDurationMinutes,
        })
        .select()
        .single();

      if (pollError) throw pollError;
      const poll = pollData;

      const windowsPayload = filledWindows.map((w) => {
        const startLocal = w.start as Date;
        const endLocal = w.end as Date;

        const startUtc = convertLocalToUtc(startLocal, timezone);
        const endUtc = convertLocalToUtc(endLocal, timezone);

        if (endUtc <= startUtc) {
          throw new Error("Each window's end time must be after its start time.");
        }

        const minutes =
          (endUtc.getTime() - startUtc.getTime()) / (1000 * 60);

        if (minutes < gameDurationMinutes) {
          throw new Error(
            "Each window must be at least as long as the game duration."
          );
        }

        return {
          poll_id: poll.id,
          window_start_utc: startUtc.toISOString(),
          window_end_utc: endUtc.toISOString(),
          duration_minutes: minutes,
        };
      });

      const { error: windowsError } = await supabase
        .from("session_poll_windows")
        .insert(windowsPayload);

      if (windowsError) throw windowsError;

      router.push(`/campaigns/${campaignId}/polls/${poll.id}`);
    } catch (err: any) {
      console.error(err);
      setError(err.message ?? "Something went wrong creating the poll.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-10 px-4">
      <h1 className="text-2xl font-bold mb-6">Create New Session Poll</h1>

      <form onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div className="rounded-md bg-red-100 text-red-800 px-4 py-2 text-sm">
            {error}
          </div>
        )}

        <div className="space-y-2">
          <label className="block text-sm font-medium">Title</label>
          <input
            className="w-full rounded-md border px-3 py-2 bg-black/20 border-zinc-700"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Session 5 – Goblin Ambush"
          />
        </div>

        <div className="space-y-2">
          <label className="block text-sm font-medium">Location</label>
          <input
            className="w-full rounded-md border px-3 py-2 bg-black/20 border-zinc-700"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Sam's place, Roll20, etc."
          />
        </div>

        <div className="flex flex-wrap gap-4">
          <div className="space-y-2">
            <label className="block text-sm font-medium">
              Game duration (hours)
            </label>
            <input
              type="number"
              min={1}
              max={8}
              className="w-24 rounded-md border px-3 py-2 bg-black/20 border-zinc-700"
              value={durationHours}
              onChange={(e) => setDurationHours(Number(e.target.value))}
            />
          </div>

          <div className="space-y-2">
            <label className="block text-sm font-medium">Timezone</label>
            <input
              className="w-64 rounded-md border px-3 py-2 bg-black/20 border-zinc-700"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            />
            <p className="text-xs text-zinc-400">
              We&apos;ll use this when converting windows to UTC.
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">
              Windows when the game could happen
            </h2>
            <button
              type="button"
              onClick={addWindow}
              className="text-sm rounded-md border px-3 py-1 hover:bg-white/5 border-zinc-700"
            >
              + Add window
            </button>
          </div>

          <p className="text-sm text-zinc-400">
            Each window must be at least as long as the game duration. Players
            will paint their availability inside these windows.
          </p>

          <div className="space-y-3">
            {windows.map((w) => (
              <div
                key={w.id}
                className="flex flex-col gap-3 rounded-md border px-3 py-3 border-zinc-700"
              >
                <div className="flex flex-wrap gap-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium">Start</label>
                    <DatePicker
                      selected={w.start}
                      onChange={(date) =>
                        setWindows((prev) =>
                          prev.map((win) =>
                            win.id === w.id
                              ? { ...win, start: date as Date }
                              : win
                          )
                        )
                      }
                      showTimeSelect
                      timeIntervals={30}
                      dateFormat="MMM d, yyyy h:mm aa"
                      className="rounded-md border px-2 py-1 bg-black/20 border-zinc-700"
                      placeholderText="Select start"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium">End</label>
                    <DatePicker
                      selected={w.end}
                      onChange={(date) =>
                        setWindows((prev) =>
                          prev.map((win) =>
                            win.id === w.id
                              ? { ...win, end: date as Date }
                              : win
                          )
                        )
                      }
                      showTimeSelect
                      timeIntervals={30}
                      dateFormat="MMM d, yyyy h:mm aa"
                      className="rounded-md border px-2 py-1 bg-black/20 border-zinc-700"
                      placeholderText="Select end"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => removeWindow(w.id)}
                  className="self-end text-xs text-red-400 hover:text-red-300"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="rounded-md bg-emerald-500 px-4 py-2 text-sm font-semibold text-black hover:bg-emerald-400 disabled:opacity-50"
        >
          {isSubmitting ? "Creating..." : "Create Poll"}
        </button>
      </form>
    </div>
  );
}
