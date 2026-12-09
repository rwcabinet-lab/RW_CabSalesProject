import { describe, it, expect } from "vitest";
import {
  WRAP_UP_NOTES_MIN_LENGTH,
  WRAP_UP_NOTES_PLACEHOLDER,
  isValidWrapUpNotes,
  requiresWrapUpNotes,
} from "@/lib/constants";
import { isNonSkippedWrapUpMilestone } from "@/lib/status-report-utils";

describe("6-3 收尾完成備註必填規則", () => {
  it("僅 6-3 收尾於非略過完成時需強制填寫備註", () => {
    expect(requiresWrapUpNotes("6-3")).toBe(true);
    expect(requiresWrapUpNotes("6-3", false)).toBe(true);
    expect(requiresWrapUpNotes("6-3", true)).toBe(false);
    expect(requiresWrapUpNotes("6-2")).toBe(false);
    expect(requiresWrapUpNotes("6-4")).toBe(false);
    expect(requiresWrapUpNotes("X-1")).toBe(false);
    expect(requiresWrapUpNotes(null)).toBe(false);
    expect(requiresWrapUpNotes(undefined)).toBe(false);
  });

  it("備註去除前後空白後須至少 5 個字", () => {
    expect(WRAP_UP_NOTES_MIN_LENGTH).toBe(5);
    expect(isValidWrapUpNotes(undefined)).toBe(false);
    expect(isValidWrapUpNotes("")).toBe(false);
    expect(isValidWrapUpNotes("      ")).toBe(false);
    expect(isValidWrapUpNotes("OK")).toBe(false);
    expect(isValidWrapUpNotes("  收尾完成  ")).toBe(false);
    expect(isValidWrapUpNotes("矽利康收邊")).toBe(true);
    expect(isValidWrapUpNotes("門片調整完成並清潔")).toBe(true);
  });

  it("備註欄提示文字統一", () => {
    expect(WRAP_UP_NOTES_PLACEHOLDER).toBe("請說明收尾處理內容或原因");
  });

  it("案件現況統計之收尾檢討僅納入已完成且未略過之 6-3 收尾", () => {
    expect(
      isNonSkippedWrapUpMilestone({
        stageCode: "6-3",
        status: "COMPLETED",
        actualDueDate: "2026-12-09",
        notes: "門片微調與矽利康收邊",
      }),
    ).toBe(true);

    // 略過（無實際完成日或含【已略過】標記）不列入檢討
    expect(
      isNonSkippedWrapUpMilestone({
        stageCode: "6-3",
        status: "COMPLETED",
        actualDueDate: null,
        notes: "【已略過】客戶自行處理",
      }),
    ).toBe(false);
    expect(
      isNonSkippedWrapUpMilestone({
        stageCode: "6-3",
        status: "COMPLETED",
        actualDueDate: "2026-12-09",
        notes: "【已略過】",
      }),
    ).toBe(false);

    // 尚未完成或其他進度不列入
    expect(
      isNonSkippedWrapUpMilestone({
        stageCode: "6-3",
        status: "IN_PROGRESS",
        actualDueDate: null,
        notes: "",
      }),
    ).toBe(false);
    expect(
      isNonSkippedWrapUpMilestone({
        stageCode: "6-2",
        status: "COMPLETED",
        actualDueDate: "2026-12-09",
        notes: "追補料完成",
      }),
    ).toBe(false);
  });
});
