// 개인정보 삭제·고객정보 접근 기록 (FE-21 · O-09)
// 서버 BE-19 운영 API와 연결합니다. 두 기능 모두 최고 운영자(SUPER)만 쓸 수 있어요.
// - POST /api/v1/admin/privacy/deletions : 문의 단위 삭제. 하나라도 지울 수 없으면 아무것도 지우지 않아요(422).
// - GET  /api/v1/admin/access-logs       : 접근 기록. 한 번에 31일까지, 읽지 못하면 502(0건으로 답하지 않음).
import { ApiError, requestApi } from "../api.ts";
import { adminFailure } from "./live-api.ts";
import type { AdminErrorCode } from "./types.ts";

// ── 화면에서 쓰는 모양 ─────────────────────────

/** 삭제 근거. 근거 없이는 지우지 않아요. */
export type DeletionBasis = "CUSTOMER_REQUEST" | "RETENTION_EXPIRED";

export const BASIS_LABEL: Record<DeletionBasis, string> = {
  CUSTOMER_REQUEST: "고객의 삭제 요청",
  RETENTION_EXPIRED: "보관기간 지남",
};

/** 지우지 않고 남긴 것 */
export type KeptRecord = "RESERVATION_RECORD" | "CONSENT_RECORD";

export const KEPT_LABEL: Record<KeptRecord, string> = {
  RESERVATION_RECORD: "예약 기록과 그 고객 정보",
  CONSENT_RECORD: "동의 기록",
};

export type DeletedInquiry = {
  inquiryId: string;
  messages: number;
  photos: number;
  fields: number;
  customerDeleted: boolean;
  kept: KeptRecord[];
};

export type FailedInquiry = { inquiryId: string; reason: string };

export type DeletionResult = {
  deleted: DeletedInquiry[];
  failed: FailedInquiry[];
};

/** 지울 수 없는(또는 실패한) 이유 → 운영자가 할 일까지 적은 문장 */
export const DELETE_REASON_LABEL: Record<string, string> = {
  INQUIRY_NOT_FOUND: "없는 문의 번호예요. 번호를 다시 확인해 주세요.",
  OPEN_INQUIRY: "아직 처리 중인 문의예요. 상담이 끝난 뒤에 지울 수 있어요.",
  ACTIVE_RESERVATION:
    "진행 중인 예약이 있어요. 방문이 끝나거나 예약이 취소된 뒤에 지울 수 있어요.",
  RETENTION_NOT_EXPIRED:
    "아직 보관기간 안이에요. '고객의 삭제 요청'이 맞는지 확인해 주세요.",
  RETENTION_PERIOD_UNDEFINED:
    "팀에서 보관기간을 아직 정하지 않아 '보관기간 지남'으로는 지울 수 없어요.",
  PHOTO_DELETE_FAILED:
    "사진 파일을 지우지 못했어요. 이 문의는 그대로 남아 있으니 다시 시도해 주세요.",
  DATA_DELETE_FAILED:
    "기록을 지우지 못했어요. 이 문의는 그대로 남아 있으니 다시 시도해 주세요.",
};

export const deleteReasonText = (reason: string) =>
  DELETE_REASON_LABEL[reason] ?? `처리하지 못했어요. (${reason})`;

export type AccessLogItem = {
  at: number;
  actorType: string;
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  result: "SUCCESS" | "PARTIAL" | "FAILED" | string;
};

export type AccessLogPage = {
  items: AccessLogItem[];
  page: number;
  totalElements: number;
  totalPages: number;
  isLast: boolean;
  /** 기록이 너무 많아 일부만 읽었어요 → 기간이나 대상을 좁혀 다시 조회 */
  truncated: boolean;
};

export type AccessLogFilter = {
  /** 한국 날짜 YYYY-MM-DD. 둘 다 비우면 서버가 오늘까지 7일을 보여줘요. */
  from?: string;
  to?: string;
  targetType?: string;
  targetId?: string;
  page?: number;
};

export const ACTION_LABEL: Record<string, string> = {
  VIEW: "조회",
  UPDATE: "수정",
  DELETE: "삭제",
};

export const ACTOR_LABEL: Record<string, string> = {
  ADMIN: "운영자",
  OWNER: "사장님",
  CUSTOMER: "고객",
  INQUIRY: "고객(문의 링크)",
};

const targets: Record<string, string> = {
  INQUIRY: "문의",
  "INQUIRY.FIELDS": "접수 항목",
  "INQUIRY.LIST": "문의 목록",
  "INQUIRY.MESSAGES": "대화 내용",
  "INQUIRY.STATUS": "문의 상태",
  "INQUIRY.HANDLER": "문의 담당자",
  PHOTO: "문의 사진",
  HANDOFF_REQUEST: "상담 인계 요청",
  RESERVATION: "예약",
  OWNER: "업체",
  "OWNER.HOME": "사장님 홈",
  PRIVACY_DELETION: "개인정보 삭제 요청",
};

export const TARGET_LABEL: Record<string, string> = {
  ...targets,
  ACCESS_LOG: "접근 기록 전체 조회",
  ...Object.fromEntries(
    Object.entries(targets).map(([key, label]) => [
      `ACCESS_LOG.${key}`,
      `접근 기록 조회 · ${label}`,
    ]),
  ),
};

export const RESULT_LABEL: Record<string, string> = {
  SUCCESS: "성공",
  PARTIAL: "일부만 처리",
  FAILED: "실패",
};

/** 접근 기록 조회에서 고를 수 있는 대상 (서버는 대문자로 돌려줘요) */
export const TARGET_OPTIONS = [
  { value: "", label: "전체" },
  ...Object.entries(TARGET_LABEL).map(([key, label]) => ({
    value: key.toLowerCase(),
    label,
  })),
];

/**
 * 실패 종류 (운영 공통 + 이 화면 전용)
 * - DELETE_NOT_ALLOWED: 하나라도 지울 수 없어 아무것도 지우지 않음 (reasons에 문의별 이유)
 * - LOG_UNAVAILABLE: 접근 기록을 읽지 못함 (0건과 구분)
 */
export type PrivacyErrorCode =
  AdminErrorCode | "DELETE_NOT_ALLOWED" | "LOG_UNAVAILABLE";

export type PrivacyResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: PrivacyErrorCode;
      fields?: Record<string, string>;
      reasons?: FailedInquiry[];
    };

export const PRIVACY_ERROR_MESSAGE: Partial<Record<PrivacyErrorCode, string>> =
  {
    DELETE_NOT_ALLOWED:
      "지금 지울 수 없는 문의가 있어서 아무것도 지우지 않았어요. 아래 이유를 확인해 주세요.",
    LOG_UNAVAILABLE:
      "접근 기록을 불러오지 못했어요. 기록이 없는 것이 아니니 잠시 후 다시 조회해 주세요.",
    ROLE_REQUIRED: "최고 운영자만 볼 수 있고 처리할 수 있어요.",
  };

// ── 입력 확인 ─────────────────────────────

const MAX_IDS = 50;
const MAX_DAYS = 31;
const positiveId = /^[1-9]\d{0,17}$/;
const validDeletionId = (id: string) =>
  positiveId.test(id) && Number.isSafeInteger(Number(id));

export function targetError({ targetId, targetType }: AccessLogFilter) {
  const id = targetId?.trim();
  if (!id) return null;
  if (!targetType) return "번호로 찾으려면 조회 대상을 먼저 선택해 주세요.";
  return positiveId.test(id)
    ? null
    : "대상 번호는 0으로 시작하지 않는 18자리 이내의 숫자로 적어 주세요.";
}

/** '101, 102 103' 같은 입력 → 중복을 뺀 문의 번호 목록 */
export function parseInquiryIds(
  text: string,
): { ok: true; ids: string[] } | { ok: false; error: string } {
  const parts = text
    .split(/[\s,]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0)
    return { ok: false, error: "지울 문의 번호를 입력해 주세요." };
  const bad = parts.find((p) => !validDeletionId(p));
  if (bad)
    return {
      ok: false,
      error:
        "올바른 문의 번호가 아니에요. 각 번호의 숫자와 자릿수를 확인해 주세요.",
    };
  const ids = [...new Set(parts)];
  if (ids.length > MAX_IDS)
    return {
      ok: false,
      error: `한 번에 ${MAX_IDS}건까지 지울 수 있어요. 지금 ${ids.length}건이에요.`,
    };
  return { ok: true, ids };
}

/** 참조 값: 로그에 남으므로 이름·전화번호가 들어가지 않게 영문·숫자·-·_만 */
export function referenceError(reference: string): string | null {
  if (!reference) return null;
  if (/^[A-Za-z0-9_-]{1,50}$/.test(reference)) return null;
  return "영문·숫자·-·_만 50자까지 쓸 수 있어요. 이름이나 전화번호는 넣지 마세요.";
}

/** 조회 기간: 둘 다 비우거나 둘 다 채우고, 시작 ≤ 끝, 31일 이내 */
export function rangeError(from?: string, to?: string): string | null {
  if (!from && !to) return null;
  if (!from || !to) return "시작일과 종료일을 모두 골라 주세요.";
  const a = Date.parse(`${from}T00:00:00+09:00`);
  const b = Date.parse(`${to}T00:00:00+09:00`);
  if (Number.isNaN(a) || Number.isNaN(b)) return "날짜를 다시 골라 주세요.";
  if (a > b) return "시작일이 종료일보다 늦어요.";
  if ((b - a) / 86_400_000 + 1 > MAX_DAYS)
    return `한 번에 ${MAX_DAYS}일까지 조회할 수 있어요.`;
  return null;
}

// ── 서버 연결 ─────────────────────────────

type ServerDeleted = {
  inquiryId: number;
  messages: number;
  photos: number;
  fields: number;
  customerDeleted: boolean;
  kept: KeptRecord[] | null;
};
type ServerFailed = { inquiryId: number; reason: string };

export type ServerDeletionResponse = {
  deleted: ServerDeleted[];
  failed: ServerFailed[];
};

export type ServerAccessLogPage = {
  content: {
    at: string;
    actorType: string;
    actorId: number | null;
    action: string;
    targetType: string;
    targetId: number | null;
    result: string;
  }[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  isLast: boolean;
  truncated: boolean;
};

const json = (token: string) => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${token}`,
});

export function mapDeletion(r: ServerDeletionResponse): DeletionResult {
  return {
    deleted: (r.deleted ?? []).map((d) => ({
      inquiryId: String(d.inquiryId),
      messages: d.messages,
      photos: d.photos,
      fields: d.fields,
      customerDeleted: d.customerDeleted,
      kept: d.kept ?? [],
    })),
    failed: (r.failed ?? []).map((f) => ({
      inquiryId: String(f.inquiryId),
      reason: f.reason,
    })),
  };
}

export function mapAccessLogs(r: ServerAccessLogPage): AccessLogPage {
  return {
    items: (r.content ?? []).map((i) => ({
      at: Date.parse(i.at) || 0,
      actorType: i.actorType,
      actorId: i.actorId == null ? null : String(i.actorId),
      action: i.action,
      targetType: i.targetType.toUpperCase(),
      targetId: i.targetId == null ? null : String(i.targetId),
      result: i.result,
    })),
    page: r.page,
    totalElements: r.totalElements,
    totalPages: r.totalPages,
    isLast: r.isLast,
    truncated: r.truncated,
  };
}

export function accessLogQuery(filter: AccessLogFilter, size = 50): string {
  const params = new URLSearchParams();
  if (filter.targetType) params.set("targetType", filter.targetType);
  if (filter.targetId?.trim()) params.set("targetId", filter.targetId.trim());
  if (filter.from) params.set("from", filter.from);
  if (filter.to) params.set("to", filter.to);
  params.set("page", String(filter.page ?? 0));
  params.set("size", String(size));
  return `/api/v1/admin/access-logs?${params.toString()}`;
}

function privacyFailure(
  error: unknown,
  fallback: "LOAD_FAILED" | "SAVE_FAILED",
): PrivacyResult<never> {
  if (error instanceof ApiError) {
    if (error.code === "PRIVACY_DELETE_NOT_ALLOWED") {
      const raw = (error.result as { reasons?: ServerFailed[] } | null)
        ?.reasons;
      return {
        ok: false,
        code: "DELETE_NOT_ALLOWED",
        reasons: Array.isArray(raw)
          ? raw.map((r) => ({
              inquiryId: String(r.inquiryId),
              reason: r.reason,
            }))
          : [],
      };
    }
    if (error.code === "ACCESS_LOG_QUERY_FAILED")
      return { ok: false, code: "LOG_UNAVAILABLE" };
  }
  return adminFailure(error, fallback);
}

export async function deletePrivacyLive(
  token: string,
  input: { inquiryIds: string[]; basis: DeletionBasis; reference?: string },
): Promise<PrivacyResult<DeletionResult>> {
  if (
    !input.inquiryIds.length ||
    input.inquiryIds.length > MAX_IDS ||
    !input.inquiryIds.every(validDeletionId)
  )
    return { ok: false, code: "INVALID" };
  try {
    const res = await requestApi<ServerDeletionResponse>(
      "/api/v1/admin/privacy/deletions",
      {
        method: "POST",
        headers: json(token),
        body: JSON.stringify({
          inquiryIds: input.inquiryIds.map(Number),
          basis: input.basis,
          ...(input.reference ? { reference: input.reference } : {}),
        }),
      },
    );
    return { ok: true, data: mapDeletion(res) };
  } catch (e) {
    return privacyFailure(e, "SAVE_FAILED");
  }
}

export async function fetchAccessLogsLive(
  token: string,
  filter: AccessLogFilter,
): Promise<PrivacyResult<AccessLogPage>> {
  if (targetError(filter)) return { ok: false, code: "INVALID" };
  try {
    const res = await requestApi<ServerAccessLogPage>(accessLogQuery(filter), {
      headers: { Authorization: `Bearer ${token}` },
    });
    return { ok: true, data: mapAccessLogs(res) };
  } catch (e) {
    return privacyFailure(e, "LOAD_FAILED");
  }
}

// ── 예시(목업) ─────────────────────────────
// 화면 확인용. 실제 고객정보는 쓰지 않아요.
// 문의 번호 규칙: 9로 끝나면 진행 중 예약, 8로 끝나면 처리 중 문의, 7로 끝나면 사진 삭제 실패, 999 이상은 없는 문의

export const mockPrivacyConfig = { delayMs: 300, now: () => Date.now() };

const wait = () =>
  mockPrivacyConfig.delayMs > 0
    ? new Promise((r) => setTimeout(r, mockPrivacyConfig.delayMs))
    : Promise.resolve();

function mockBlocker(id: string, basis: DeletionBasis): string | null {
  if (Number(id) >= 999) return "INQUIRY_NOT_FOUND";
  if (id.endsWith("9")) return "ACTIVE_RESERVATION";
  if (id.endsWith("8")) return "OPEN_INQUIRY";
  if (basis === "RETENTION_EXPIRED") return "RETENTION_PERIOD_UNDEFINED";
  return null;
}

export async function deletePrivacyMock(
  role: "SUPER" | "STAFF",
  input: { inquiryIds: string[]; basis: DeletionBasis; reference?: string },
): Promise<PrivacyResult<DeletionResult>> {
  await wait();
  if (role !== "SUPER") return { ok: false, code: "ROLE_REQUIRED" };
  const reasons = input.inquiryIds
    .map((id) => ({ inquiryId: id, reason: mockBlocker(id, input.basis) }))
    .filter((r): r is FailedInquiry => r.reason !== null);
  if (reasons.length > 0)
    return { ok: false, code: "DELETE_NOT_ALLOWED", reasons };
  const result: DeletionResult = { deleted: [], failed: [] };
  for (const id of input.inquiryIds) {
    if (id.endsWith("7")) {
      result.failed.push({ inquiryId: id, reason: "PHOTO_DELETE_FAILED" });
      continue;
    }
    const n = Number(id);
    result.deleted.push({
      inquiryId: id,
      messages: 4 + (n % 5),
      photos: n % 3,
      fields: 5,
      customerDeleted: n % 2 === 0,
      kept:
        n % 2 === 0
          ? ["CONSENT_RECORD"]
          : ["RESERVATION_RECORD", "CONSENT_RECORD"],
    });
  }
  return { ok: true, data: result };
}

export async function fetchAccessLogsMock(
  role: "SUPER" | "STAFF",
  filter: AccessLogFilter,
): Promise<PrivacyResult<AccessLogPage>> {
  await wait();
  if (role !== "SUPER") return { ok: false, code: "ROLE_REQUIRED" };
  const now = mockPrivacyConfig.now();
  const H = 3_600_000;
  const all: AccessLogItem[] = [
    {
      at: now - 0.2 * H,
      actorType: "ADMIN",
      actorId: "1",
      action: "DELETE",
      targetType: "PRIVACY_DELETION",
      targetId: null,
      result: "SUCCESS",
    },
    {
      at: now - 0.2 * H,
      actorType: "ADMIN",
      actorId: "1",
      action: "DELETE",
      targetType: "INQUIRY",
      targetId: "106",
      result: "SUCCESS",
    },
    {
      at: now - 2 * H,
      actorType: "OWNER",
      actorId: "12",
      action: "VIEW",
      targetType: "INQUIRY.FIELDS",
      targetId: "101",
      result: "SUCCESS",
    },
    {
      at: now - 5 * H,
      actorType: "OWNER",
      actorId: "12",
      action: "UPDATE",
      targetType: "INQUIRY.FIELDS",
      targetId: "101",
      result: "SUCCESS",
    },
    {
      at: now - 26 * H,
      actorType: "ADMIN",
      actorId: "2",
      action: "UPDATE",
      targetType: "OWNER",
      targetId: "12",
      result: "SUCCESS",
    },
    {
      at: now - 50 * H,
      actorType: "ADMIN",
      actorId: "1",
      action: "DELETE",
      targetType: "PRIVACY_DELETION",
      targetId: null,
      result: "FAILED",
    },
  ];
  const items = all.filter(
    (i) =>
      (!filter.targetType ||
        i.targetType === filter.targetType.toUpperCase()) &&
      (!filter.targetId?.trim() || i.targetId === filter.targetId.trim()),
  );
  return {
    ok: true,
    data: {
      items,
      page: 0,
      totalElements: items.length,
      totalPages: items.length ? 1 : 0,
      isLast: true,
      truncated: false,
    },
  };
}
