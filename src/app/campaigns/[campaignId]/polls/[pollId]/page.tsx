"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

type PollStatus = "open" | "closed" | null;

type Poll = {
  id: string;
  title: string;
  location: string | null;
  game_duration_minutes: number | null;
  status: PollStatus;
};

type Window = {
  id: string;
  window_start_utc: string;
  window_end_utc: string;
};

type Session = {
  id: string;
  title: string;
  location: string | null;
  start_time_utc: string;
  duration_minutes: number | null;
  status: string | null;
};

type AvailabilityPreference = "yes" | "maybe";

type AvailabilityBlock = {
  id: string;
  poll_id: string;
  window_id: string;
  user_id: string | null;
  start_time_utc: string;
  end_time_utc: string;
  preference: AvailabilityPreference;
};

type NormalizedAvailabilityBlock = AvailabilityBlock & {
  user_key: string;
  start: Date;
  end: Date;
};

type SuggestedSlot = {
  id: string;
  window_id: string;
  start: Date;
  end: Date;
  yesCount: number;
  maybeCount: number;
  score: number;
};

type AvailabilityRange = {
  start: Date;
  end: Date;
  preference: AvailabilityPreference;
};

type AvailabilityGridProps = {
  window: Window;
  myBlocks: AvailabilityBlock[];
  onSaveRanges: (ranges: AvailabilityRange[]) => Promise<void>;
  saving: boolean;
  disabled?: boolean;
};

type CellState = "empty" | "yes" | "maybe";

type Cell = {
  index: number;
  start: Date;
  end: Date;
  state: CellState;
};

/**
 * Simple helper to get a stable per-browser UUID we can use as user_id
 * (no real auth yet, but keeps "your" availability separate).
 */
function getOrCreateClientUserId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const key = "dnd-scheduler-user-id";
    const existing = window.localStorage.getItem(key);
    if (existing) return existing;

    let generated: string;
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      generated = (crypto as any).randomUUID();
    } else {
      // Fallback UUID v4-ish
      generated = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
        /[xy]/g,
        (c) => {
          const r = (Math.random() * 16) | 0;
          const v = c === "x" ? r : (r & 0x3) | 0x8;
          return v.toString(16);
        }
      );
    }
    window.localStorage.setItem(key, generated);
    return generated;
  } catch {
    return null;
  }
}

/**
 * Paintable 30-minute grid for a single GM window.
 * Shows labels above boxes; wraps into rows.
 */
function AvailabilityGrid({
  window,
  myBlocks,
  onSaveRanges,
  saving,
  disabled,
}: AvailabilityGridProps) {
  const isDisabled = !!disabled;
  const [cells, setCells] = useState<Cell[]>([]);
  const [paintState, setPaintState] = useState<CellState | null>(null);
  const [isPainting, setIsPainting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // Simple time formatter for tooltips
  const formatTimeShort = (date: Date) =>
    date.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });

  // Compact range label: e.g. "1–1:30pm", "1:30–2pm", "9:30–10pm"
  const formatTimeRangeCompact = (start: Date, end: Date) => {
    const sH24 = start.getHours();
    const eH24 = end.getHours();
    const sM = start.getMinutes();
    const eM = end.getMinutes();

    const sSuffix = sH24 >= 12 ? "pm" : "am";
    const eSuffix = eH24 >= 12 ? "pm" : "am";

    const sHour12 = ((sH24 + 11) % 12) + 1;
    const eHour12 = ((eH24 + 11) % 12) + 1;

    const sMinStr = sM === 0 ? "" : `:${sM.toString().padStart(2, "0")}`;
    const eMinStr = eM === 0 ? "" : `:${eM.toString().padStart(2, "0")}`;

    // Same am/pm: only show suffix once at the end.
    if (sSuffix === eSuffix) {
      const left = sM === 0 ? `${sHour12}` : `${sHour12}${sMinStr}`;
      const right =
        eM === 0
          ? `${eHour12}${eSuffix}`
          : `${eHour12}${eMinStr}${eSuffix}`;
      return `${left}–${right}`;
    }

    // Different am/pm → show suffix on both
    const leftFull =
      sM === 0
        ? `${sHour12}${sSuffix}`
        : `${sHour12}${sMinStr}${sSuffix}`;
    const rightFull =
      eM === 0
        ? `${eHour12}${eSuffix}`
        : `${eHour12}${eMinStr}${eSuffix}`;

    return `${leftFull}–${rightFull}`;
  };

  // Build initial cells whenever window or myBlocks change
  useEffect(() => {
    const windowStart = new Date(window.window_start_utc);
    const windowEnd = new Date(window.window_end_utc);
    const stepMs = 30 * 60 * 1000;

    const newCells: Cell[] = [];
    let index = 0;

    for (
      let t = windowStart.getTime();
      t + stepMs <= windowEnd.getTime();
      t += stepMs
    ) {
      const start = new Date(t);
      const end = new Date(t + stepMs);

      let state: CellState = "empty";

      const yesCover = myBlocks.some((b) => {
        if (b.preference !== "yes") return false;
        const bs = new Date(b.start_time_utc).getTime();
        const be = new Date(b.end_time_utc).getTime();
        return bs <= start.getTime() && be >= end.getTime();
      });

      const maybeCover = !yesCover
        ? myBlocks.some((b) => {
            if (b.preference !== "maybe") return false;
            const bs = new Date(b.start_time_utc).getTime();
            const be = new Date(b.end_time_utc).getTime();
            return bs <= start.getTime() && be >= end.getTime();
          })
        : false;

      if (yesCover) state = "yes";
      else if (maybeCover) state = "maybe";

      newCells.push({ index, start, end, state });
      index++;
    }

    setCells(newCells);
  }, [window, myBlocks]);

  const nextState = (current: CellState): CellState => {
    if (current === "empty") return "yes";
    if (current === "yes") return "maybe";
    return "empty";
  };

  const applyStateToCell = (cellIndex: number, newState: CellState) => {
    setCells((prev) =>
      prev.map((c) =>
        c.index === cellIndex ? { ...c, state: newState } : c
      )
    );
  };

  const handleCellMouseDown = (cell: Cell) => {
    if (isDisabled) return;
    const newState = nextState(cell.state);
    setPaintState(newState);
    setIsPainting(true);
    applyStateToCell(cell.index, newState);
  };

  const handleCellMouseEnter = (cell: Cell) => {
    if (isDisabled) return;
    if (!isPainting || paintState === null) return;
    applyStateToCell(cell.index, paintState);
  };

  const handleMouseUpOrLeave = () => {
    if (isDisabled) return;
    setIsPainting(false);
    setPaintState(null);
  };

  const handleSaveClick = async () => {
    if (isDisabled) return;
    try {
      setLocalError(null);

      // Merge consecutive cells of the same non-empty state into ranges
      const ranges: AvailabilityRange[] = [];
      let runState: CellState | null = null;
      let runStart: Date | null = null;
      let runEnd: Date | null = null;

      for (const cell of cells) {
        if (cell.state === "empty") {
          if (runState && runState !== "empty" && runStart && runEnd) {
            ranges.push({
              start: runStart,
              end: runEnd,
              preference: runState as AvailabilityPreference,
            });
          }
          runState = null;
          runStart = null;
          runEnd = null;
          continue;
        }

        if (!runState) {
          // Start new run
          runState = cell.state;
          runStart = cell.start;
          runEnd = cell.end;
        } else if (
          cell.state === runState &&
          runEnd &&
          cell.start.getTime() === runEnd.getTime()
        ) {
          // Extend current run
          runEnd = cell.end;
        } else {
          // Close previous run & start a new one
          if (runState !== "empty" && runStart && runEnd) {
            ranges.push({
              start: runStart,
              end: runEnd,
              preference: runState as AvailabilityPreference,
            });
          }
          runState = cell.state;
          runStart = cell.start;
          runEnd = cell.end;
        }
      }

      if (runState && runState !== "empty" && runStart && runEnd) {
        ranges.push({
          start: runStart,
          end: runEnd,
          preference: runState as AvailabilityPreference,
        });
      }

      await onSaveRanges(ranges);
    } catch (err: any) {
      setLocalError(
        err?.message ?? "Failed to save availability for this window."
      );
    }
  };

  return (
    <div
      className="space-y-3 rounded-md border border-gray-700 bg-gray-900 p-4"
      onMouseUp={handleMouseUpOrLeave}
      onMouseLeave={handleMouseUpOrLeave}
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-gray-100">
            Paint your availability
          </p>
          <p className="text-xs text-gray-400">
            Each block is a 30-minute segment (e.g. 1–1:30pm, 1:30–2pm). Click
            a slot to cycle: empty → yes → maybe. Click &amp; drag to paint.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded bg-emerald-500" />{" "}
            Yes
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded bg-amber-500" />{" "}
            Maybe
          </span>
        </div>
      </div>

      {isDisabled && (
        <p className="text-xs text-yellow-300">
          This poll is closed. Availability is read-only.
        </p>
      )}

      {cells.length === 0 ? (
        <p className="text-sm text-gray-400">
          This window is shorter than 30 minutes, so there are no slots to mark.
        </p>
      ) : (
        <div className="pb-2">
          <div className="flex flex-wrap gap-2">
            {cells.map((cell) => {
              let colorClasses =
                "border border-gray-600 bg-black hover:bg-gray-800";
              if (cell.state === "yes") {
                colorClasses = "border border-emerald-500 bg-emerald-600";
              } else if (cell.state === "maybe") {
                colorClasses = "border border-amber-500 bg-amber-500";
              }

              return (
                <div
                  key={cell.index}
                  className="flex flex-col items-center gap-1"
                >
                  <div className="text-[11px] text-gray-400 whitespace-nowrap">
                    {formatTimeRangeCompact(cell.start, cell.end)}
                  </div>
                  <button
                    type="button"
                    className={`h-10 w-14 rounded text-[11px] font-medium text-gray-100 transition-colors ${
                      isDisabled ? "opacity-50 cursor-not-allowed" : ""
                    } ${colorClasses}`}
                    onMouseDown={() => handleCellMouseDown(cell)}
                    onMouseEnter={() => handleCellMouseEnter(cell)}
                    title={`${formatTimeShort(cell.start)}–${formatTimeShort(
                      cell.end
                    )}`}
                  >
                    {cell.state === "empty"
                      ? ""
                      : cell.state === "yes"
                      ? "YES"
                      : "MAYBE"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {localError && (
        <p className="text-xs text-red-400 mt-1">{localError}</p>
      )}

      <div className="pt-2">
        <button
          type="button"
          onClick={handleSaveClick}
          disabled={saving || isDisabled}
          className="rounded bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:bg-blue-300"
        >
          {saving ? "Saving…" : "Save availability"}
        </button>
      </div>
    </div>
  );
}


export default function PollDetailPage() {
  const params = useParams<{ campaignId: string; pollId: string }>();
  const pollId = params?.pollId;
  const campaignId = params?.campaignId;

  const [poll, setPoll] = useState<Poll | null>(null);
  const [windows, setWindows] = useState<Window[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // User identity (per-browser UUID)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);

  const [session, setSession] = useState<Session | null>(null);

  const fetchSessionForPoll = async (pollId: string) => {
    try {
      const { data, error } = await supabase
        .from("sessions")
        .select(
          "id, title, location, start_time_utc, duration_minutes, status"
        )
        .eq("poll_id", pollId)
        .order("start_time_utc", { ascending: true })
        .limit(1);

      if (error) {
        console.error("Error fetching session for poll:", error);
        return;
      }

      if (data && data.length > 0) {
        setSession(data[0] as Session);
      } else {
        setSession(null);
      }
    } catch (e) {
      console.error("Unexpected error fetching session for poll:", e);
    }
  };

  // Availability state
  const [availabilityBlocks, setAvailabilityBlocks] = useState<AvailabilityBlock[]>([]);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [deletingBlockId, setDeletingBlockId] = useState<string | null>(null);
  const [savingGrid, setSavingGrid] = useState(false);
  const [noAvailabilityWindows, setNoAvailabilityWindows] = useState<string[]>([]);

  const [selectedWindowId, setSelectedWindowId] = useState<string>("");

  // Suggested slots (best-time logic)
  const [suggestedSlots, setSuggestedSlots] = useState<SuggestedSlot[]>([]);
  const [heatmapSlots, setHeatmapSlots] = useState<SuggestedSlot[]>([]);
  const [suggestionError, setSuggestionError] = useState<string | null>(null);
  const [confirmingSlotId, setConfirmingSlotId] = useState<string | null>(null);
  const [confirmationMessage, setConfirmationMessage] = useState<string | null>(
    null
  );

  // Ref to scroll into view when a window is selected
  const availabilityFormRef = useRef<HTMLDivElement | null>(null);

  // Initialize per-browser user id
  useEffect(() => {
    const id = getOrCreateClientUserId();
    setCurrentUserId(id);
  }, []);

  // Load "no availability" markers from localStorage for this poll + user
  useEffect(() => {
    if (!currentUserId || !pollId) return;

    try {
      const key = `noAvailability:${currentUserId}:${pollId}`;
      const stored = window.localStorage.getItem(key);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          setNoAvailabilityWindows(parsed);
        }
      }
    } catch (e) {
      console.error("Failed to load no-availability markers", e);
    }
  }, [currentUserId, pollId]);

  useEffect(() => {
    if (!pollId) return;

    const fetchData = async () => {
      setLoading(true);
      setError(null);

      try {
        // Fetch poll
        const { data: pollData, error: pollError } = await supabase
          .from("session_polls")
          .select("id, title, location, game_duration_minutes, status")
          .eq("id", pollId)
          .single();

        if (pollError) {
          console.error("Error fetching poll:", pollError);
          throw new Error(pollError.message || "Failed to load poll");
        }

        setPoll(pollData as Poll);

        // Fetch GM windows
        const { data: windowsData, error: windowsError } = await supabase
          .from("session_poll_windows")
          .select("id, window_start_utc, window_end_utc")
          .eq("poll_id", pollId)
          .order("window_start_utc", { ascending: true });

        if (windowsError) {
          console.error("Error fetching windows:", windowsError);
          throw new Error(windowsError.message || "Failed to load windows");
        }

        const typedWindows = (windowsData || []) as Window[];
        setWindows(typedWindows);

        // Preselect the first window
        if (!selectedWindowId && typedWindows.length > 0) {
          setSelectedWindowId(typedWindows[0].id);
        }

        // Fetch availability blocks for this poll (all users)
        await fetchAvailabilityBlocks(pollId);

        // Fetch any confirmed session for this poll
        await fetchSessionForPoll(pollId);
      } catch (err: any) {
        setError(err?.message ?? "Failed to load poll");
      } finally {
        setLoading(false);
      }
    };

    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollId]);

  const fetchAvailabilityBlocks = async (pollId: string) => {
    try {
      setAvailabilityLoading(true);
      setAvailabilityError(null);

      const { data, error } = await supabase
        .from("poll_availability_blocks")
        .select(
          "id, poll_id, window_id, user_id, start_time_utc, end_time_utc, preference"
        )
        .eq("poll_id", pollId)
        .order("start_time_utc", { ascending: true });

      if (error) {
        console.error("Error fetching availability blocks:", error);
        throw new Error(error.message || "Failed to load availability");
      }

      setAvailabilityBlocks((data || []) as AvailabilityBlock[]);
    } catch (err: any) {
      setAvailabilityError(err?.message ?? "Failed to load availability");
    } finally {
      setAvailabilityLoading(false);
    }
  };

  const formatDateTimeLocal = (isoString: string) => {
    const date = new Date(isoString);
    return date.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  const formatDateTimeLocalFromDate = (date: Date) => {
    return date.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  const findWindowById = (id: string | null | undefined): Window | undefined =>
    windows.find((w) => w.id === id);

  const handleSelectWindow = (windowId: string) => {
    setSelectedWindowId(windowId);
    if (availabilityFormRef.current) {
      availabilityFormRef.current.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  };

  const handleDeleteBlock = async (blockId: string) => {
    if (!pollId) return;
    setAvailabilityError(null);
    setDeletingBlockId(blockId);

    try {
      const { error } = await supabase
        .from("poll_availability_blocks")
        .delete()
        .eq("id", blockId);

      if (error) {
        console.error("Error deleting availability block:", error);
        throw new Error(error.message || "Failed to delete availability block");
      }

      // Optimistic update: remove from state
      setAvailabilityBlocks((prev) => prev.filter((b) => b.id !== blockId));
    } catch (err: any) {
      setAvailabilityError(err?.message ?? "Failed to delete availability block");
    } finally {
      setDeletingBlockId(null);
    }
  };

  const myBlocksForSelectedWindow: AvailabilityBlock[] =
    currentUserId && selectedWindowId
      ? availabilityBlocks.filter(
          (b) => b.user_id === currentUserId && b.window_id === selectedWindowId
        )
      : [];

  // Compute suggested slots AND heatmap slots whenever poll/windows/availability change
  useEffect(() => {
    setSuggestionError(null);

    if (!poll?.game_duration_minutes) {
      setSuggestedSlots([]);
      setHeatmapSlots([]);
      return;
    }
    if (windows.length === 0 || availabilityBlocks.length === 0) {
      setSuggestedSlots([]);
      setHeatmapSlots([]);
      return;
    }

    const gameDurationMinutes = poll.game_duration_minutes;
    const gameDurationMs = gameDurationMinutes * 60 * 1000;
    const stepMs = 30 * 60 * 1000; // 30-minute increments

    // Normalize availability blocks: add user_key + Date objects
    const normalized: NormalizedAvailabilityBlock[] = availabilityBlocks.map(
      (b, idx) => ({
        ...b,
        user_key: b.user_id ?? `anon-${idx}`,
        start: new Date(b.start_time_utc),
        end: new Date(b.end_time_utc),
      })
    );

    const userKeys = Array.from(new Set(normalized.map((b) => b.user_key)));

    const allSlots: SuggestedSlot[] = [];

    for (const window of windows) {
      const windowStart = new Date(window.window_start_utc);
      const windowEnd = new Date(window.window_end_utc);

      let currentStart = new Date(windowStart);

      while (currentStart.getTime() + gameDurationMs <= windowEnd.getTime()) {
        const currentEnd = new Date(currentStart.getTime() + gameDurationMs);

        let yesCount = 0;
        let maybeCount = 0;

        for (const userKey of userKeys) {
          const userBlocks = normalized.filter((b) => b.user_key === userKey);

          const hasYes = userBlocks.some(
            (b) =>
              b.preference === "yes" &&
              b.start.getTime() <= currentStart.getTime() &&
              b.end.getTime() >= currentEnd.getTime()
          );

          let hasMaybe = false;
          if (!hasYes) {
            hasMaybe = userBlocks.some(
              (b) =>
                b.preference === "maybe" &&
                b.start.getTime() <= currentStart.getTime() &&
                b.end.getTime() >= currentEnd.getTime()
            );
          }

          if (hasYes) yesCount++;
          else if (hasMaybe) maybeCount++;
        }

        // Only keep slots where at least someone might attend
        if (yesCount > 0 || maybeCount > 0) {
          const score = yesCount * 2 + maybeCount;
          allSlots.push({
            id: `${window.id}-${currentStart.toISOString()}`,
            window_id: window.id,
            start: new Date(currentStart),
            end: currentEnd,
            yesCount,
            maybeCount,
            score,
          });
        }

        currentStart = new Date(currentStart.getTime() + stepMs);
      }
    }

    allSlots.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.start.getTime() - b.start.getTime();
    });

    // Show all valid candidate times for now
    setSuggestedSlots(allSlots);
    setHeatmapSlots(allSlots);

  }, [availabilityBlocks, windows, poll]);

  const handleConfirmSlot = async (slot: SuggestedSlot) => {
    if (!poll || !pollId || !campaignId) {
      setSuggestionError("Missing poll or campaign information.");
      return;
    }

    if (!poll.game_duration_minutes) {
      setSuggestionError("Game duration is not set for this poll.");
      return;
    }

    try {
      setConfirmingSlotId(slot.id);
      setSuggestionError(null);

      // Create session
      const { error: sessionError } = await supabase.from("sessions").insert({
        campaign_id: campaignId,
        poll_id: pollId,
        title: poll.title,
        location: poll.location,
        start_time_utc: slot.start.toISOString(),
        duration_minutes: poll.game_duration_minutes,
        status: "scheduled",
      });

      if (sessionError) {
        console.error("Error creating session:", sessionError);
        throw new Error(sessionError.message || "Failed to create session");
      }

      // Close the poll
      const { error: pollUpdateError } = await supabase
        .from("session_polls")
        .update({ status: "closed" })
        .eq("id", pollId);

      if (pollUpdateError) {
        console.error("Error updating poll status:", pollUpdateError);
        throw new Error(pollUpdateError.message || "Failed to close poll");
      }

      setPoll({ ...poll, status: "closed" });

      setConfirmationMessage(
        `Session confirmed for ${formatDateTimeLocalFromDate(slot.start)}`
      );

      // Refresh the session info for this poll
      await fetchSessionForPoll(pollId);
    } catch (err: any) {
      setSuggestionError(err?.message ?? "Failed to confirm session");
    } finally {
      setConfirmingSlotId(null);
    }
  };

  const handleClosePollWithoutSession = async () => {
    if (!poll || !pollId) return;
    try {
      setSuggestionError(null);

      const { error: pollUpdateError } = await supabase
        .from("session_polls")
        .update({ status: "closed" })
        .eq("id", pollId);

      if (pollUpdateError) {
        console.error("Error updating poll status:", pollUpdateError);
        throw new Error(pollUpdateError.message || "Failed to close poll");
      }

      setPoll({ ...poll, status: "closed" });
      setConfirmationMessage("Poll closed without scheduling a session.");
    } catch (err: any) {
      setSuggestionError(err?.message ?? "Failed to close poll");
    }
  };

  const handleSaveGridRanges = async (ranges: AvailabilityRange[]) => {
    if (!pollId) throw new Error("Missing poll id.");
    if (!selectedWindowId) throw new Error("No window selected.");
    if (!currentUserId) throw new Error("Unable to identify current user.");

    setAvailabilityError(null);
    setSavingGrid(true);

    try {
      // Clear existing blocks for this user & window
      const { error: deleteError } = await supabase
        .from("poll_availability_blocks")
        .delete()
        .eq("poll_id", pollId)
        .eq("window_id", selectedWindowId)
        .eq("user_id", currentUserId);

      if (deleteError) {
        console.error("Error deleting old blocks:", deleteError);
        throw new Error(deleteError.message || "Failed to clear old availability");
      }

      // Insert new ranges, if any
      if (ranges.length > 0) {
        const insertRows = ranges.map((r) => ({
          poll_id: pollId,
          window_id: selectedWindowId,
          user_id: currentUserId,
          start_time_utc: r.start.toISOString(),
          end_time_utc: r.end.toISOString(),
          preference: r.preference,
        }));

        const { error: insertError } = await supabase
          .from("poll_availability_blocks")
          .insert(insertRows);

        if (insertError) {
          console.error("Error inserting new blocks:", insertError);
          throw new Error(insertError.message || "Failed to save new availability");
        }
      }

      // Update "no availability" markers in local state + localStorage
      const key = `noAvailability:${currentUserId}:${pollId}`;
      setNoAvailabilityWindows((prev) => {
        let next: string[];
        if (ranges.length === 0) {
          // user explicitly said "no availability" for this window
          next = prev.includes(selectedWindowId)
            ? prev
            : [...prev, selectedWindowId];
        } else {
          // user has some availability; clear the "no availability" marker
          next = prev.filter((id) => id !== selectedWindowId);
        }

        try {
          window.localStorage.setItem(key, JSON.stringify(next));
        } catch (e) {
          console.error("Failed to persist no-availability markers", e);
        }

        return next;
      });

      // Refresh full list (for suggestions + global view)
      await fetchAvailabilityBlocks(pollId);
    } finally {
      setSavingGrid(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <p>Loading poll...</p>
      </main>
    );
  }

  if (error || !poll) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        <h1 className="text-2xl font-bold mb-4">Poll not found</h1>
        {error && <p className="text-red-600">{error}</p>}
      </main>
    );
  }

  const gameDurationHours = poll.game_duration_minutes
    ? poll.game_duration_minutes / 60
    : null;

    const selectedWindow = selectedWindowId
    ? findWindowById(selectedWindowId)
    : undefined;

  const groupedHeatmapByDay = heatmapSlots.reduce<
    { key: string; label: string; slots: SuggestedSlot[] }[]
  >((acc, slot) => {
    const d = slot.start;
    const key = d.toISOString().slice(0, 10); // YYYY-MM-DD
    let group = acc.find((g) => g.key === key);
    if (!group) {
      group = {
        key,
        label: d.toLocaleDateString(undefined, {
          weekday: "short",
          month: "short",
          day: "numeric",
        }),
        slots: [],
      };
      acc.push(group);
    }
    group.slots.push(slot);
    return acc;
  }, []);

  return (
    <main className="mx-auto max-w-3xl p-6 space-y-8">
      <section>
        <h1 className="text-3xl font-bold mb-2">{poll.title}</h1>
        {poll.location && (
          <p className="text-gray-300">Location: {poll.location}</p>
        )}
        {gameDurationHours && (
          <p className="text-gray-300">
            Game duration: {gameDurationHours} hour
            {gameDurationHours !== 1 ? "s" : ""}
          </p>
        )}
        <p className="mt-1 text-sm text-gray-400">
          Status:{" "}
          <span className="font-medium">
            {poll.status === "closed" ? "Closed" : "Open"}
          </span>
        </p>
        {campaignId && (
          <p className="mt-2 text-sm text-gray-500">
            Campaign ID: <code>{campaignId}</code>
          </p>
        )}

        {session && (
          <div className="mt-4 rounded border border-emerald-700 bg-emerald-950/40 px-4 py-3 space-y-1">
            <h2 className="text-sm font-semibold text-emerald-200">
              Confirmed session
            </h2>
            <p className="text-sm text-emerald-50">
              {formatDateTimeLocal(session.start_time_utc)}
            </p>
            {session.location && (
              <p className="text-xs text-emerald-100">
                Location: {session.location}
              </p>
            )}
            {session.duration_minutes && (
              <p className="text-xs text-emerald-100">
                Duration: {session.duration_minutes / 60} hour
                {session.duration_minutes / 60 !== 1 ? "s" : ""}
              </p>
            )}
            <p className="text-[11px] uppercase tracking-wide text-emerald-300">
              Status: {session.status ?? "scheduled"}
            </p>
          </div>
        )}
      </section>

      {/* GM windows as selectable cards */}
      <section>
        <h2 className="text-xl font-semibold mb-2">GM windows</h2>
        {windows.length === 0 ? (
          <p className="text-gray-400">
            No windows have been defined for this poll yet.
          </p>
        ) : (
          <div className="space-y-2">
            {windows.map((w) => {
              const isSelected = w.id === selectedWindowId;

              const hasMyAvailability =
                !!currentUserId &&
                availabilityBlocks.some(
                  (b) => b.user_id === currentUserId && b.window_id === w.id
                );

              const hasNoAvailabilityResponse =
                !!currentUserId && noAvailabilityWindows.includes(w.id);

              const hasResponded = hasMyAvailability || hasNoAvailabilityResponse;

              return (
                <div
                  key={w.id}
                  className={`flex items-center justify-between gap-3 rounded px-3 py-2 text-sm ${
                    isSelected
                      ? "border border-blue-400 bg-blue-900/40 text-blue-50"
                      : "border border-gray-700 bg-gray-900 text-gray-100"
                  }`}
                >
                  <div>
                    <div className="font-medium">
                      {formatDateTimeLocal(w.window_start_utc)} —{" "}
                      {formatDateTimeLocal(w.window_end_utc)}
                    </div>
                    <div className="text-xs text-gray-400">
                      Window ID: <code>{w.id}</code>
                    </div>

                    {isSelected && (
                      <div className="mt-1 text-xs text-blue-200">
                        Selected for painting availability
                      </div>
                    )}

                    {hasMyAvailability && (
                      <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-900/60 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                        <span className="inline-block h-2 w-2 rounded-full bg-emerald-400" />
                        You&apos;ve added availability
                      </div>
                    )}

                    {!hasMyAvailability && hasNoAvailabilityResponse && (
                      <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-gray-800 px-2 py-0.5 text-[11px] font-medium text-gray-200">
                        <span className="inline-block h-2 w-2 rounded-full bg-gray-400" />
                        You responded: no availability
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSelectWindow(w.id)}
                    disabled={poll.status === "closed"}
                    className={`rounded px-3 py-1.5 text-xs font-semibold ${
                      poll.status === "closed"
                        ? "border border-gray-700 text-gray-500 cursor-not-allowed"
                        : isSelected
                        ? "bg-blue-500 text-white hover:bg-blue-400"
                        : "border border-gray-500 text-gray-100 hover:bg-gray-800"
                    }`}
                  >
                    {poll.status === "closed"
                      ? "Poll closed"
                      : isSelected
                      ? "Selected"
                      : hasResponded
                      ? "Edit response"
                      : "Add availability"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Paintable grid for the selected window */}
      <section
        className="border-t border-gray-800 pt-6 space-y-4"
        ref={availabilityFormRef}
      >
        <h2 className="text-xl font-semibold mb-1">Your availability</h2>
        <p className="text-sm text-gray-400">
          Choose one of the GM&apos;s windows above, then paint when you can play
          inside that window. Empty slots mean you can&apos;t make it. Each block is a 30-minute segment.
        </p>

        {!selectedWindow ? (
          <p className="text-sm text-gray-500">
            No window selected. Pick one of the GM windows above to paint your
            availability.
          </p>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-gray-200">
              Selected GM window:{" "}
              <span className="font-medium">
                {formatDateTimeLocal(selectedWindow.window_start_utc)} —{" "}
                {formatDateTimeLocal(selectedWindow.window_end_utc)}
              </span>
            </p>
            <AvailabilityGrid
              window={selectedWindow}
              myBlocks={myBlocksForSelectedWindow}
              onSaveRanges={handleSaveGridRanges}
              saving={savingGrid}
              disabled={poll.status === "closed"}
            />
          </div>
        )}

        {availabilityError && (
          <p className="mt-2 text-sm text-red-400">{availabilityError}</p>
        )}
      </section>

      {/* List of all availability blocks */}
      <section className="border-t border-gray-800 pt-6">
        <h3 className="text-lg font-semibold mb-2">All availability blocks</h3>
        {availabilityLoading ? (
          <p className="text-sm text-gray-400">Loading availability…</p>
        ) : availabilityBlocks.length === 0 ? (
          <p className="text-sm text-gray-400">
            No availability has been added yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {availabilityBlocks.map((block, idx) => {
              const window = findWindowById(block.window_id);
              const labelPrefix =
                block.preference === "yes" ? "✅ yes" : "🤔 maybe";

              const isMe = block.user_id && block.user_id === currentUserId;

              return (
                <li
                  key={block.id}
                  className="flex items-start justify-between gap-3 rounded border border-gray-700 bg-gray-900 px-3 py-2 text-sm text-gray-100"
                >
                  <div>
                    <div className="font-medium">
                      {labelPrefix}: {formatDateTimeLocal(block.start_time_utc)} —{" "}
                      {formatDateTimeLocal(block.end_time_utc)}
                    </div>
                    {window && (
                      <div className="text-xs text-gray-400">
                        Within GM window:{" "}
                        {formatDateTimeLocal(window.window_start_utc)} —{" "}
                        {formatDateTimeLocal(window.window_end_utc)}
                      </div>
                    )}
                    <div className="text-xs text-gray-500">
                      {block.user_id ? (
                        isMe ? (
                          <span>You (user id {block.user_id})</span>
                        ) : (
                          <span>Other player: {block.user_id}</span>
                        )
                      ) : (
                        <span>Anonymous-{idx}</span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteBlock(block.id)}
                    disabled={deletingBlockId === block.id}
                    className="mt-1 rounded border border-red-300 px-2 py-1 text-xs font-medium text-red-200 hover:bg-red-900/40 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {deletingBlockId === block.id ? "Deleting…" : "Delete"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Best-time suggestions + Heatmap + Confirm session */}
      <section className="border-t border-gray-800 pt-6 pb-10 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold">Suggested session times</h3>
          {poll.status !== "closed" && (
            <button
              type="button"
              onClick={handleClosePollWithoutSession}
              className="rounded border border-gray-600 px-3 py-1.5 text-xs font-semibold text-gray-100 hover:bg-gray-800"
            >
              Close poll without scheduling
            </button>
          )}
        </div>

        {groupedHeatmapByDay.length > 0 && (
          <div className="space-y-3">
            <p className="text-xs text-gray-400">
              Group availability across all candidate start times. Each row is a day;
              each block is one possible session start.
            </p>

            {groupedHeatmapByDay.map((group) => (
              <div key={group.key} className="space-y-1">
                <div className="text-xs font-medium text-gray-200">
                  {group.label}
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex flex-wrap gap-[2px] rounded border border-gray-800 bg-black p-2">
                    {group.slots.map((slot, idx) => {
                      const totalVotes = slot.yesCount + slot.maybeCount;
                      let color = "bg-gray-800";
                      if (totalVotes > 0) {
                        if (slot.yesCount >= 2) color = "bg-emerald-500";
                        else if (slot.yesCount === 1) color = "bg-emerald-600";
                        else if (slot.maybeCount >= 2) color = "bg-amber-500";
                        else color = "bg-amber-600";
                      }

                      return (
                        <div
                          key={slot.id}
                          className={`h-4 w-4 ${color}`}
                          title={`${formatDateTimeLocalFromDate(
                            slot.start
                          )} — yes: ${slot.yesCount}, maybe: ${
                            slot.maybeCount
                          } (score ${slot.score})`}
                        />
                      );
                    })}
                  </div>
                </div>
                <div className="flex flex-wrap gap-[2px] pl-[74px]">
                  {group.slots.map((slot, idx) => (
                    <div
                      key={`${slot.id}-label`}
                      className="w-4 text-[9px] text-gray-500 text-center"
                    >
                      {idx % 2 === 0
                        ? slot.start.toLocaleTimeString(undefined, {
                            hour: "numeric",
                          })
                        : ""}
                    </div>
                  ))}
                </div>
              </div>
            ))}

            <div className="flex flex-wrap items-center gap-3 text-[11px] text-gray-400">
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-3 w-3 bg-gray-800" /> No one
                available
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-3 w-3 bg-amber-600" /> Mostly maybe
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-3 w-3 bg-emerald-600" /> At least 1
                yes
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="inline-block h-3 w-3 bg-emerald-500" /> 2+ yes
              </span>
            </div>
          </div>
        )}

        {poll.status === "closed" && (
          <p className="text-sm text-green-400">
            This poll is closed. You can still see the top suggested times below.
          </p>
        )}

        {suggestionError && (
          <p className="text-sm text-red-400">{suggestionError}</p>
        )}
        {confirmationMessage && (
          <p className="text-sm text-green-400">{confirmationMessage}</p>
        )}

        {!poll.game_duration_minutes ? (
          <p className="text-sm text-gray-400">
            Set a game duration when creating the poll to see suggested times.
          </p>
        ) : windows.length === 0 ? (
          <p className="text-sm text-gray-400">
            Add at least one GM window to get suggested session times.
          </p>
        ) : availabilityBlocks.length === 0 ? (
          <p className="text-sm text-gray-400">
            Once players add availability, suggested times will appear here.
          </p>
        ) : suggestedSlots.length === 0 ? (
          <p className="text-sm text-gray-400">
            No candidate times found where anyone is available for the full game
            duration. Try adjusting windows or asking players to mark more
            availability.
          </p>
        ) : (
          <ul className="space-y-3">
            {suggestedSlots.map((slot) => (
              <li
                key={slot.id}
                className="rounded border border-gray-700 bg-gray-900 px-3 py-3 text-sm text-gray-100"
              >
                <div className="font-medium">
                  {formatDateTimeLocalFromDate(slot.start)} —{" "}
                  {formatDateTimeLocalFromDate(slot.end)}
                </div>
                <div className="mt-1 text-sm">
                  <span className="mr-3">✅ {slot.yesCount} yes</span>
                  <span className="mr-3">🤔 {slot.maybeCount} maybe</span>
                  <span className="text-xs text-gray-400">
                    Score: {slot.score} (yes ×2 + maybe ×1)
                  </span>
                </div>
                {poll.status !== "closed" && (
                  <button
                    type="button"
                    onClick={() => handleConfirmSlot(slot)}
                    disabled={confirmingSlotId === slot.id}
                    className="mt-2 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:bg-emerald-300"
                  >
                    {confirmingSlotId === slot.id
                      ? "Confirming..."
                      : "Confirm this time"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
