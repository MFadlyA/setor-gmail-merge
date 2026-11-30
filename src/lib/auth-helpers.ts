import { supabaseAdmin } from "./supabase/admin";
import {
  DEFAULT_ADMIN_EMAILS,
  getAdminEmails,
  isKnownAdminEmail,
} from "./admin-whitelist";

export { DEFAULT_ADMIN_EMAILS, getAdminEmails, isKnownAdminEmail };

/**
 * Checks if a given email or profile has admin privileges.
 * STRICT: Only authorized admin emails (default: komangabiw@gmail.com) are allowed.
 */
export async function verifyIsAdmin(
  userId?: string | null,
  email?: string | null
): Promise<{ isAdmin: boolean; profile?: any }> {
  if (!userId) {
    return { isAdmin: false };
  }

  const adminEmails = getAdminEmails();

  // Always fetch authoritative user record from Supabase Auth to verify email,
  // confirmation state, ban status, and Google OAuth identity (blocks direct Supabase email signup bypass)
  let authUser: any = null;
  try {
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
    if (error || !data?.user) {
      return { isAdmin: false };
    }
    authUser = data.user;
  } catch (e) {
    console.warn("Could not lookup auth user in verifyIsAdmin:", e);
    return { isAdmin: false };
  }

  const userEmail = (authUser.email || email || "").toLowerCase().trim();
  if (!userEmail || !adminEmails.includes(userEmail)) {
    return { isAdmin: false };
  }

  if (authUser.banned_until && new Date(authUser.banned_until).getTime() > Date.now()) {
    return { isAdmin: false };
  }

  if (!authUser.email_confirmed_at) {
    return { isAdmin: false };
  }

  const providers: string[] = Array.isArray(authUser.app_metadata?.providers)
    ? authUser.app_metadata.providers.map((p: unknown) => String(p).toLowerCase())
    : [];
  const primaryProvider = String(authUser.app_metadata?.provider || "").toLowerCase();
  const hasGoogleIdentity =
    primaryProvider === "google" ||
    providers.includes("google") ||
    (Array.isArray(authUser.identities) &&
      authUser.identities.some((id: any) => String(id?.provider || "").toLowerCase() === "google"));

  if (!hasGoogleIdentity) {
    return { isAdmin: false };
  }

  // User is verified Google-authenticated admin!
  // Now ensure profile exists and has Admin role in database
  let profileData: any = null;
  try {
    const { data: existingProfile } = await supabaseAdmin
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();

    const authMeta = authUser.user_metadata;
    const detectedAvatar = authMeta?.avatar_url || authMeta?.picture || null;

    if (existingProfile) {
      profileData = {
        ...existingProfile,
        avatar_url: existingProfile.avatar_url || detectedAvatar,
      };

      const updates: any = {};
      if (existingProfile.role !== "Admin") {
        updates.role = "Admin";
        profileData.role = "Admin";
      }
      if (!existingProfile.avatar_url && detectedAvatar) {
        updates.avatar_url = detectedAvatar;
      }
      if (Object.keys(updates).length > 0) {
        updates.updated_at = new Date().toISOString();
        await supabaseAdmin
          .from("profiles")
          .update(updates)
          .eq("id", userId);
      }
    } else {
      // Auto-create profile with Admin role
      const { data: newProfile } = await supabaseAdmin
        .from("profiles")
        .insert({
          id: userId,
          email: userEmail,
          name: authMeta?.full_name || authMeta?.name || "Komang Abiw (Admin)",
          role: "Admin",
          avatar_url: detectedAvatar,
        })
        .select()
        .maybeSingle();
      profileData = newProfile;
    }
  } catch (dbErr) {
    console.warn("Profile sync error in verifyIsAdmin:", dbErr);
  }

  return {
    isAdmin: true,
    profile: profileData || {
      id: userId,
      name: "Komang Abiw",
      email: userEmail,
      role: "Admin",
      avatar_url: null,
    },
  };
}
