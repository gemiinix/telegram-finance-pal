import { supabase } from "@/lib/supabase";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type ConditionType = "contains" | "starts_with" | "equals" | "regex";
export type ActionType = "set_category" | "set_description" | "set_account" | "set_installments";

export type AutomationRule = {
  id: string;
  user_id: string;
  name: string;
  condition_type: ConditionType;
  condition_value: string;
  action_type: ActionType;
  action_value: string;
  enabled: boolean;
  priority: number;
  created_at: string;
  updated_at: string;
};

/* ------------------------------------------------------------------ */
/* Condition matching                                                   */
/* ------------------------------------------------------------------ */

export function matchesCondition(
  description: string,
  conditionType: ConditionType,
  conditionValue: string
): boolean {
  const desc = description.toLowerCase();
  const value = conditionValue.toLowerCase();

  switch (conditionType) {
    case "contains":
      return desc.includes(value);
    case "starts_with":
      return desc.startsWith(value);
    case "equals":
      return desc === value;
    case "regex":
      try {
        const regex = new RegExp(conditionValue, "i");
        return regex.test(description);
      } catch {
        return false;
      }
    default:
      return false;
  }
}

/* ------------------------------------------------------------------ */
/* Apply rules                                                         */
/* ------------------------------------------------------------------ */

/**
 * Fetch all enabled rules for the user (ordered by priority DESC) and
 * apply matching ones. Higher-priority rules take precedence — if two
 * rules set the same action_type, the first match (higher priority) wins.
 *
 * Returns the fields that SHOULD be set on a new transaction.
 * Does NOT modify any transaction itself.
 */
export async function applyRules(
  userId: string,
  description: string
): Promise<{
  category_id?: string;
  description?: string;
  account_id?: string;
  installment_count?: number;
}> {
  const { data: rules, error } = await supabase
    .from("automation_rules")
    .select("*")
    .eq("user_id", userId)
    .eq("enabled", true)
    .order("priority", { ascending: false });

  if (error || !rules) return {};

  const result: Record<string, string | number> = {};
  const appliedActions = new Set<string>();

  for (const rule of rules as AutomationRule[]) {
    if (!matchesCondition(description, rule.condition_type, rule.condition_value)) {
      continue;
    }

    // Higher-priority rule already set this action — skip
    if (appliedActions.has(rule.action_type)) {
      continue;
    }

    appliedActions.add(rule.action_type);

    switch (rule.action_type) {
      case "set_category":
        result.category_id = rule.action_value;
        break;
      case "set_description":
        result.description = rule.action_value;
        break;
      case "set_account":
        result.account_id = rule.action_value;
        break;
      case "set_installments":
        result.installment_count = parseInt(rule.action_value, 10) || 1;
        break;
    }
  }

  return result;
}

/* ------------------------------------------------------------------ */
/* Test rules (for the UI test feature)                                */
/* ------------------------------------------------------------------ */

/**
 * Test a description against ALL user rules (enabled and disabled),
 * returning each rule and whether it matched.
 */
export async function testRules(
  userId: string,
  testDescription: string
): Promise<Array<{ rule: AutomationRule; matched: boolean }>> {
  const { data: rules, error } = await supabase
    .from("automation_rules")
    .select("*")
    .eq("user_id", userId)
    .order("priority", { ascending: false });

  if (error || !rules) return [];

  return (rules as AutomationRule[]).map((rule) => ({
    rule,
    matched: matchesCondition(testDescription, rule.condition_type, rule.condition_value),
  }));
}
