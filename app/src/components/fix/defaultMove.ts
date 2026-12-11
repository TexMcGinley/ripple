// The move the fix form offers first (run B2, F2). A preset can name its own
// (presets.json defaultFix, checked by hand). Otherwise: to = the direct buyer
// with the largest high-end loss among buyers for which the shocked input is
// critical; from = the direct buyer with the most supply left among buyers for
// which it is not critical. Without both, the old rule: the second direct
// buyer receives from the first.
import type { MoveFix, ScenarioResults } from "@ripple/shared";
import { shockedInputKey, splitIndustryId } from "@ripple/shared";
import { fixCapFor } from "./cap.js";

export function defaultMove(results: Pick<ScenarioResults, "firstHop" | "hits" | "scenario">, presetDefault?: MoveFix): MoveFix | null {
  const ids = new Set(results.firstHop.map((row) => row.industryId));
  if (presetDefault && ids.has(presetDefault.from) && ids.has(presetDefault.to)) {
    const cap = fixCapFor(results.firstHop, presetDefault.from, presetDefault.to).capUsd;
    return { ...presetDefault, amountUsd: Math.min(presetDefault.amountUsd, cap) };
  }
  const input = shockedInputKey(results.scenario.shock);
  const criticalBuyers = new Set(
    results.scenario.assumptions.critical.filter((pair) => pair.on && pair.supplier === input).map((pair) => pair.buyer),
  );
  const isCritical = (id: string) => criticalBuyers.has(splitIndustryId(id).sector);
  const high = new Map(results.hits.map((hit) => [hit.industryId, hit.lossHighUsd]));
  let to: string | null = null;
  let from: string | null = null;
  let bestHigh = 0;
  let bestLeft = 0;
  for (const row of results.firstHop) {
    if (isCritical(row.industryId)) {
      const loss = high.get(row.industryId) ?? 0;
      if (loss > bestHigh) {
        bestHigh = loss;
        to = row.industryId;
      }
    } else {
      const left = row.flowUsd - row.lostUsd;
      if (left > bestLeft) {
        bestLeft = left;
        from = row.industryId;
      }
    }
  }
  if (!to || !from) {
    to = results.firstHop[1]?.industryId ?? results.firstHop[0]?.industryId ?? null;
    from = results.firstHop.find((row) => row.industryId !== to)?.industryId ?? null;
  }
  if (!to || !from || to === from) return null;
  return { kind: "move", from, to, amountUsd: fixCapFor(results.firstHop, from, to).capUsd };
}
