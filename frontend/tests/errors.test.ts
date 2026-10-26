import { describe, it, expect } from "vitest";
import { normalizeError } from "@/lib/errors";

describe("normalizeError", () => {
  it("映射已知错误码为用户文案", () => {
    const e = normalizeError(
      { error: { code: "INVALID_FILE_TYPE", message: "x" } },
      400,
    );
    expect(e.userMessage).toContain("文件类型");
  });

  it("未知错误码给兜底文案", () => {
    const e = normalizeError({ error: { code: "UNKNOWN", message: "x" } });
    expect(e.userMessage).toContain("操作未成功");
  });

  it("无 payload 时也能归一化", () => {
    const e = normalizeError(null, 500);
    expect(e.code).toBe("UNKNOWN");
    expect(e.retryable).toBe(false);
  });
});
