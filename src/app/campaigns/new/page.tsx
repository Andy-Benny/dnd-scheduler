"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

export default function NewCampaignPage() {
  const router = useRouter();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [defaultTimezone, setDefaultTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || ""
  );
  const [defaultLocation, setDefaultLocation] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError("Campaign name is required.");
      return;
    }

    try {
      setSubmitting(true);

      const { data, error } = await supabase
        .from("campaigns")
        .insert({
          name: name.trim(),
          description: description.trim() || null,
          default_timezone: defaultTimezone.trim() || null,
          default_location: defaultLocation.trim() || null,
          // owner_id can be null for now; will hook to auth later
        })
        .select("id")
        .single();

      if (error) {
        console.error("Error creating campaign:", error);
        throw new Error(error.message || "Failed to create campaign");
      }

      const campaignId = data?.id as string;
      router.push(`/campaigns/${campaignId}`);
    } catch (err: any) {
      setError(err?.message ?? "Failed to create campaign");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-2xl p-6 space-y-6">
      <header>
        <h1 className="text-3xl font-bold mb-1">New campaign</h1>
        <p className="text-sm text-gray-600">
          Set up a D&amp;D campaign to organize polls and sessions.
        </p>
      </header>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-md border border-gray-200 p-4"
      >
        <div className="space-y-1">
          <label className="block text-sm font-medium mb-1">
            Campaign name<span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            className="w-full rounded border border-gray-300 px-2 py-1 text-sm"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Curse of Strahd – Thursdays"
          />
        </div>

        <div className="space-y-1">
          <label className="block text-sm font-medium mb-1">Description</label>
          <textarea
            className="w-full rounded border border-gray-300 px-2 py-1 text-sm"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional: what this campaign is about, group notes, etc."
          />
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1">
            <label className="block text-sm font-medium mb-1">
              Default timezone
            </label>
            <input
              type="text"
              className="w-full rounded border border-gray-300 px-2 py-1 text-sm"
              value={defaultTimezone}
              onChange={(e) => setDefaultTimezone(e.target.value)}
              placeholder="America/Chicago"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-sm font-medium mb-1">
              Default location
            </label>
            <input
              type="text"
              className="w-full rounded border border-gray-300 px-2 py-1 text-sm"
              value={defaultLocation}
              onChange={(e) => setDefaultLocation(e.target.value)}
              placeholder="Online (Discord), or street address"
            />
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={submitting}
            className="rounded bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:bg-blue-300"
          >
            {submitting ? "Creating…" : "Create campaign"}
          </button>
        </div>
      </form>
    </main>
  );
}
