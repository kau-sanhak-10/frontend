import { ApiError, requestApi } from "../api.ts";
import { clearAdminSession, type AdminSession } from "./session.ts";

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

type Page<T> = {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  isLast: boolean;
};
type FailedJobs = Page<FailedJob> & { type: FailedJobType };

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
type AiUsage = {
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
export type Usage = {
  inquiries: number;
  reservations: number;
  confirmedReservations?: number;
  completedReservations?: number;
  canceledReservations?: number;
  handoffInquiries?: number;
  ownerInterventions?: number;
  followUpInquiries?: number;
  autoBookedInquiries?: number;
  ai: AiUsage;
  aiByStage?: Partial<Record<"EXTRACT" | "DECIDE" | "SUMMARY", AiUsage>>;
};
type UsageStats = {
  from: string;
  to: string;
  observedAt?: string;
  total: Usage;
  owners: { ownerId: number; businessName: string; usage: Usage }[];
};

type CurrentRules = {
  version: string;
  commitSha: string;
  deployedAt: string;
  files: { path: string; content: string }[];
};

type RuleChange = {
  commitSha: string;
  message: string;
  author: string;
  committedAt: string;
  deployed: boolean;
  isCurrent: boolean;
};

export type CaseType = "FAILURE" | "CORRECTED" | "HANDOFF";
export type ReviewStatus =
  "UNREVIEWED" | "NEEDS_REVIEW" | "CONFIRMED_ERROR" | "NOT_ERROR";
export type ErrorCategory =
  | "EXTRACTION"
  | "CLASSIFICATION"
  | "MANUAL_SEARCH"
  | "SUMMARY"
  | "FOLLOW_UP_QUESTION"
  | "HANDOFF"
  | "OTHER";
export type ReviewPriority = "HIGH" | "MEDIUM" | "LOW";
type ReviewInput = {
  reviewStatus: Exclude<ReviewStatus, "UNREVIEWED">;
  errorCategory: ErrorCategory | null;
  priority: ReviewPriority | null;
  memo: string | null;
  reviewedCorrectionRefs?: string[];
};
export type AiCaseFilter = {
  caseType?: CaseType;
  reviewStatus?: ReviewStatus;
  ownerId?: number;
  page?: number;
};
export type AiCase = {
  decisionId: number;
  ownerId: number;
  inquiryId: number;
  caseTypes: CaseType[];
  stage: string;
  failedStage: string | null;
  status: string;
  errorCode: string | null;
  ruleReason: string | null;
  modelName: string | null;
  promptVersion: string | null;
  ruleVersion: string | null;
  manualVersion: string | null;
  createdAt: string;
  corrections: {
    fieldKey: string;
    aiValue: string | null;
    correctedValue: string | null;
    correctedBy: string;
    confirmedAsAnswer: boolean;
    correctionRef?: string | null;
  }[];
  reviewStatus: ReviewStatus;
  review:
    | (Omit<ReviewInput, "reviewStatus" | "reviewedCorrectionRefs"> & {
        reviewedAt: string;
      })
    | null;
};

export function parseOptionalOwnerId(raw: string) {
  const id = raw.trim();
  return id ? (/^[0-9]+$/.test(id) ? Number(id) : NaN) : undefined;
}

// 구형 서버의 정정값은 안전 확인 및 검토 대상을 증명할 수 없다.
export function reviewableCorrectionRef(
  correction: AiCase["corrections"][number],
) {
  const { correctionRef, aiValue, correctedValue, fieldKey } = correction;
  return fieldKey !== "symptom" &&
    aiValue != null &&
    correctedValue != null &&
    typeof correctionRef === "string" &&
    /^[1-9]\d*:[1-9]\d*$/.test(correctionRef)
    ? correctionRef
    : null;
}

// 선택을 바꾸지 않으면 서버의 확정을 유지한다. 마지막 체크를 해제하면 []를 보낸다.
export function changedCorrectionRefs(
  corrections: AiCase["corrections"],
  values: FormData,
) {
  const selected = new Set(values.getAll("reviewedCorrectionRefs"));
  const refs: string[] = [];
  let changed = false;
  for (const correction of corrections) {
    const ref = reviewableCorrectionRef(correction);
    if (!ref) continue;
    if (selected.has(ref)) refs.push(ref);
    if (selected.has(ref) !== correction.confirmedAsAnswer) changed = true;
  }
  return changed ? refs : undefined;
}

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
  try {
    const headers = new Headers(options.headers);
    headers.set("Authorization", `Bearer ${session.token}`);
    return await requestApi<T>(`/api/v1/admin${path}`, {
      ...options,
      headers,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) clearAdminSession();
    throw error;
  }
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

export function autoBookingRate({
  inquiries,
  autoBookedInquiries: booked,
}: Pick<Usage, "inquiries" | "autoBookedInquiries">) {
  if (
    !Number.isSafeInteger(inquiries) ||
    inquiries < 0 ||
    booked === undefined ||
    !Number.isSafeInteger(booked) ||
    booked < 0 ||
    booked > inquiries
  )
    return "미집계";
  if (inquiries === 0) return "신규 문의 없음";
  return `${((100 * booked) / inquiries).toFixed(1)}% (${booked}/${inquiries}건)`;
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

export function loadCurrentRules(session: AdminSession) {
  return operationsRequest<CurrentRules>(session, "/rules/current", {});
}

export function loadRulesHistory(session: AdminSession, page = 0) {
  return operationsRequest<Page<RuleChange>>(
    session,
    `/rules/history?page=${page}`,
    {},
  );
}

// BE-23은 배포 전 404를 반환할 수 있으며, 빈 목록으로 바꾸지 않는다.
export function loadAiCases(session: AdminSession, filter: AiCaseFilter) {
  const query = new URLSearchParams({ page: String(filter.page ?? 0) });
  if (filter.caseType) query.set("caseType", filter.caseType);
  if (filter.reviewStatus) query.set("reviewStatus", filter.reviewStatus);
  if (filter.ownerId !== undefined)
    query.set("ownerId", String(filter.ownerId));
  return operationsRequest<Page<AiCase>>(session, `/ai-cases?${query}`, {});
}

export async function saveAiCase(
  session: AdminSession,
  decisionId: number,
  input: ReviewInput,
) {
  if (!Number.isSafeInteger(decisionId) || decisionId < 1)
    throw new RangeError("올바른 사례 ID가 필요해요.");
  const result = await operationsRequest<AiCase>(
    session,
    `/ai-cases/${decisionId}`,
    {
      method: "PATCH",
      body: JSON.stringify(input),
      headers: { "Content-Type": "application/json" },
    },
  );
  if (
    result?.decisionId !== decisionId ||
    result.reviewStatus !== input.reviewStatus ||
    !result.review
  )
    throw new Error("저장 결과를 확인하지 못했어요.");
  return result;
}
