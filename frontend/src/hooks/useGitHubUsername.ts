import { useCallback, useEffect, useState } from "react";

import { supabase } from "../lib/supabase";
import { useAuthState } from "../components/auth/AuthContext";

// Manage the GitHub username for the signed-in user.
export function useGitHubUsername() {
  const { session } = useAuthState();
  const userId = session?.user.id ?? null;
  const [username, setUsername] = useState("");
  const [manualLoading, setManualLoading] = useState(false);
  const [loadedUserId, setLoadedUserId] = useState<string | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Fetch the username without directly updating React state.
  const fetchUsername = useCallback(async (): Promise<string> => {
    // Use the app-wide verified session instead of issuing another Auth /user
    // request from every page mount.
    if (!userId) return "";

    // Read only this user's GitHub username.
    const { data, error: profileError } = await supabase
      .from("profiles")
      .select("github_username")
      .eq("id", userId)
      .maybeSingle();

    if (profileError) throw profileError;

    return data?.github_username ?? "";
  }, [userId]);

  // Load the username when the hook is first used.
  useEffect(() => {
    let active = true;
    // Fetch data asynchronously and update state after completion.
    fetchUsername()
      .then((value) => {
        if (active) {
          setUsername(value);
          setError("");
          setLoadedUserId(userId);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setUsername("");
          setLoadedUserId(userId);
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load the GitHub username."
          );
        }
      })
      ;

    // Ignore results after the component unmounts.
    return () => {
      active = false;
    };
  }, [fetchUsername, userId]);

  // Reload the username when requested by the UI.
  const reloadUsername = useCallback(async () => {
    setManualLoading(true);
    setError("");

    try {
      const value = await fetchUsername();
      setUsername(value);
      setLoadedUserId(userId);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load the GitHub username."
      );
    } finally {
      setManualLoading(false);
    }
  }, [fetchUsername, userId]);

  // Save the username to the signed-in user's profile.
  const saveUsername = useCallback(async (value: string) => {
    const cleanUsername = value.trim();

    setSaving(true);
    setError("");

    try {
      // Use the shared app session; do not trigger a separate Auth lookup.
      if (!userId) {
        throw new Error("Please sign in before saving a username.");
      }

      // Update only the current user's profile row.
      const { data, error: updateError } = await supabase
        .from("profiles")
        .update({ github_username: cleanUsername || null })
        .eq("id", userId)
        .select("id");

      if (updateError) throw updateError;

      // Check whether a profile row was updated.
      if (!data || data.length === 0) {
        throw new Error("Profile not found or update not permitted.");
      }

      setUsername(cleanUsername);
      return true;
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save the GitHub username."
      );
      return false;
    } finally {
      setSaving(false);
    }
  }, [userId]);

  // Return the profile state and actions to the page.
  return {
    username: loadedUserId === userId ? username : "",
    loading: manualLoading || loadedUserId !== userId,
    saving,
    error: loadedUserId === userId ? error : "",
    saveUsername,
    reloadUsername,
  };
}
