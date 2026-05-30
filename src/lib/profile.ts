import { supabase } from "@/lib/supabase";

export type UserProfile = {
  id: string;
  full_name: string | null;
  email: string | null;
  currency: string | null;
};

export const ensureProfile = async () => {
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;

  const user = userData.user;
  if (!user) return null;

  const fallbackName = user.user_metadata?.full_name || user.email?.split("@")[0] || "Usuário";

  const { data: existingProfile, error: selectError } = await supabase
    .from("profiles")
    .select("id, full_name, email, currency")
    .eq("id", user.id)
    .maybeSingle();

  if (selectError) throw selectError;

  if (existingProfile) {
    return existingProfile as UserProfile;
  }

  const { data: createdProfile, error: upsertError } = await supabase
    .from("profiles")
    .upsert({
      id: user.id,
      full_name: fallbackName,
      email: user.email,
      currency: "BRL",
      updated_at: new Date().toISOString(),
    })
    .select("id, full_name, email, currency")
    .single();

  if (upsertError) throw upsertError;

  return createdProfile as UserProfile;
};
