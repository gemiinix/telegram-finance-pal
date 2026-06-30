import { supabase } from "@/lib/supabase";

type AuditAction = 'create' | 'update' | 'delete' | 'pay' | 'unpay';

interface AuditLogEntry {
  entity: string;
  entity_id: string;
  action: AuditAction;
  before_data?: Record<string, any> | null;
  after_data?: Record<string, any> | null;
  metadata?: Record<string, any> | null;
}

export async function logAudit(entry: AuditLogEntry): Promise<void> {
  try {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData?.user) return;

    await supabase.from("audit_log").insert({
      user_id: userData.user.id,
      entity: entry.entity,
      entity_id: entry.entity_id,
      action: entry.action,
      before_data: entry.before_data || null,
      after_data: entry.after_data || null,
      metadata: entry.metadata || null,
    });
  } catch (error) {
    console.error("Audit log error:", error);
  }
}

export function computeChanges(
  before: Record<string, any>,
  after: Record<string, any>
): Record<string, { from: any; to: any }> {
  const changes: Record<string, { from: any; to: any }> = {};
  const allKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of allKeys) {
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      changes[key] = { from: before[key], to: after[key] };
    }
  }
  return changes;
}
