export type AppError = {
  code: string;
  message: string;
  userMessage: string;
  retryable: boolean;
  status?: number;
};

const userMessages: Record<string, string> = {
  NOT_FOUND: "内容不存在或已被删除",
  INVALID_FILE_TYPE: "文件类型不支持，请上传 jpg / png / webp 图片",
  FILE_TOO_LARGE: "图片不能超过 20MB",
  STATE_CONFLICT: "任务尚未完成，请稍候再试",
  VALIDATION_ERROR: "输入内容不符合要求，请检查后重试",
};

const retryableCodes = new Set(["NETWORK_ERROR"]);

export function normalizeError(payload: unknown, status?: number): AppError {
  const err = (payload as { error?: { code?: string; message?: string } } | null)
    ?.error;
  const code = err?.code ?? "UNKNOWN";
  const message = err?.message ?? "请求失败";
  return {
    code,
    message,
    userMessage: userMessages[code] ?? "操作未成功，请稍后重试",
    retryable: retryableCodes.has(code),
    status,
  };
}
