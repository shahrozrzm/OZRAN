import { describe, expect, it } from "vitest";
import { EXECUTOR_LOW_LAMPORTS, EXECUTOR_MIN_LAMPORTS, executorBalanceState } from "@/lib/copy-trade/executor-health";

describe("executor balance state", () => {
  it("is down below the minimum the executor needs, degraded below the low mark", () => {
    expect(EXECUTOR_MIN_LAMPORTS).toBe(5_000_000);
    expect(executorBalanceState(0)).toBe("down");
    expect(executorBalanceState(EXECUTOR_MIN_LAMPORTS - 1)).toBe("down");
    expect(executorBalanceState(EXECUTOR_MIN_LAMPORTS)).toBe("degraded");
    expect(executorBalanceState(EXECUTOR_LOW_LAMPORTS - 1)).toBe("degraded");
    expect(executorBalanceState(EXECUTOR_LOW_LAMPORTS)).toBe("operational");
  });
});
