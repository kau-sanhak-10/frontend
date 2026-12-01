import { ApiError, requestApi } from "../api.ts";
import type { AdminSession } from "./session";

export type FailedJobType = "MESSAGE" | "AI" | "NOTIFICATION" | "PHOTO";

type FailedJob = {
  jobId: number;
  ownerId?: number;
  inquiryId?: number;
  reservationId?: number;
  status: string;
  errorCode?: string;
  channel?: string;
  eventType?: string;
  recipient?: string;
  attemptCount?: number;
  nextAttemptAt?: string;
  createdAt: string;
};

type FailedJobs = {
  type: FailedJobType;
  content: FailedJob[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  isLast: boolean;
};

type RetryResult = {
  type: "NOTIFICATION";
  jobId: number;
  status: "SENT" | "FAILED" | "SKIPPED";
  attemptCount: number;
};

type IntegrationStatus = {
  checkedAt: string;
  integrations: {
    name: "AI" | "SMS" | "WEB_PUSH" | "MAP";
    status: "UP" | "DEGRADED" | "DOWN" | "UNKNOWN";
    mode: "REAL" | "FAKE";
    calls: number;
    failures: number;
    countedSince?: string;
    lastFailureAt?: string;
  }[];
};

type Tokens = { input: number; output: number };
type Usage = {
  inquiries: number;
  reservations: number;
  ai: {
    calls: number;
    firstCalls: number;
    retries: number;
    failed: number;
    timeout: number;
    invalidOutput: number;
    stale: number;
    firstCallTokens: Tokens;
    retryTokens: Tokens;
    retryLatencyMs: number;
    avgLatencyMs: number;
    maxLatencyMs: number;
  };
};
type UsageStats = {
  from: string;
  to: string;
  total: Usage;
  owners: { ownerId: number; businessName: string; usage: Usage }[];
};

async function operationsRequest<T>(
  session: AdminSession,
  path: string,
  options: RequestInit,
) {
  if (
    session.mode !== "live" ||
    !session.token ||
    session.expiresAt <= Date.now()
  )
    throw new ApiError(
      401,
      "ADMIN_SESSION_REQUIRED",
      "실제 운영자 로그인이 필요해요.",
    );
  return requestApi<T>(`/api/v1/admin${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${session.token}` },
  });
}

export function loadIntegrationStatus(
  session: AdminSession,
  signal?: AbortSignal,
) {
  return operationsRequest<IntegrationStatus>(session, "/integrations/status", {
    signal,
  });
}

export function loadFailedJobs(
  session: AdminSession,
  type: FailedJobType,
  page = 0,
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ type, page: String(page) });
  return operationsRequest<FailedJobs>(session, `/failed-jobs?${query}`, {
    signal,
  });
}

// BE-20은 현재 알림만 재처리한다. FAILED·SKIPPED는 200이어도 발송 성공이 아니다.
export async function retryNotification(
  session: AdminSession,
  jobId: number,
  signal?: AbortSignal,
) {
  if (!Number.isSafeInteger(jobId) || jobId < 1)
    throw new RangeError("올바른 작업 ID가 필요해요.");
  const result = await operationsRequest<RetryResult>(
    session,
    `/failed-jobs/NOTIFICATION/${jobId}/retry`,
    { method: "POST", signal },
  );
  if (
    result?.type !== "NOTIFICATION" ||
    result.jobId !== jobId ||
    !["SENT", "FAILED", "SKIPPED"].includes(result.status) ||
    !Number.isSafeInteger(result.attemptCount) ||
    result.attemptCount < 0
  )
    throw new Error("재처리 결과를 확인하지 못했어요.");
  return result;
}

export function loadUsageStats(
  session: AdminSession,
  filter: { from?: string; to?: string; ownerId?: number } = {},
  signal?: AbortSignal,
) {
  const query = new URLSearchParams();
  if (filter.from) query.set("from", filter.from);
  if (filter.to) query.set("to", filter.to);
  if (filter.ownerId !== undefined)
    query.set("ownerId", String(filter.ownerId));
  return operationsRequest<UsageStats>(
    session,
    query.size ? `/stats/usage?${query}` : "/stats/usage",
    { signal },
  );
}
