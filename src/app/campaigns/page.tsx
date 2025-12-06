"use client";

import { useEffect, useState } from "react";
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

export default function CampaignListPage() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchCampaigns = async () => {
      setLoading(true);
      setError(null);

      try {
        const { data, error } = await supabase
          .from("campaigns")
          .select("*")
          .order("created_at", { ascending: false });

        if (error) {
          console.error("Error loading campaigns:", error);
          throw new Error(error.message || "Failed to load campaigns");
        }

        setCampaigns(data || []);
      } catch (err: any) {
        setError(err.message ?? "Failed to load campaigns");
      } finally {
        setLoading(false);
      }
    };

    fetchCampaigns();
  }, []);

  const formatDateTimeLocal = (isoString: string) => {
    const date = new Date(isoString);
    return date.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  };

  return (
    <main className="mx-auto max-w-4xl p-6 space-y-6 text-gray-100">
      <header className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">Campaigns</h1>

        <Link
          href="/campaigns/new"
          className="rounded bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-500"
        >
          Create new campaign
        </Link>
      </header>

      {loading ? (
        <p className="text-gray-400">Loading campaigns…</p>
      ) : error ? (
        <p className="text-red-400">{error}</p>
      ) : campaigns.length === 0 ? (
        <p className="text-gray-400">
          No campaigns yet.{" "}
          <Link href="/campaigns/new" className="text-blue-400 underline">
            Create one
          </Link>
        </p>
      ) : (
        <ul className="space-y-3">
          {campaigns.map((c) => (
            <li
              key={c.id}
              className="rounded border border-gray-700 bg-gray-900 px-4 py-3"
            >
              <div className="flex items-center justify-between">
                <div>
                  <Link
                    href={`/campaigns/${c.id}`}
                    className="text-lg font-semibold text-blue-300 hover:underline"
                  >
                    {c.name}
                  </Link>

                  {c.description && (
                    <p className="text-sm text-gray-400">{c.description}</p>
                    )}

                  <p className="text-xs text-gray-500">
                    Created: {formatDateTimeLocal(c.created_at)}
                  </p>
                </div>

                <div className="text-xs text-gray-500 text-right">
                  {c.default_timezone && (
                    <div>Timezone: {c.default_timezone}</div>
                  )}
                  {c.default_location && (
                    <div>Location: {c.default_location}</div>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
