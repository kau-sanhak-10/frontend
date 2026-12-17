// 홈과 접수함이 같은 기준으로 건수를 세도록, 분류 규칙을 이 파일 한 곳에 둡니다.
import type {
  EditableFieldKey,
  FieldChange,
  InquiryDetail,
  InquiryStatus,
  InquirySummary,
  OwnerCheckReason,
  ResumeBlocker,
  SummaryField,
} from "./types";

/** 접수함 탭 (Figma B02) */
export type InquiryTab = "ALL" | "OWNER_CHECK" | "IN_PROGRESS";

/** 접수함 묶음 (Figma B02: 사장님 확인 / 덕구가 접수 중 / 예약 확정) */
export type InquiryGroup =
  "OWNER_CHECK" | "AI_INTAKE" | "OWNER_HANDLING" | "RESERVED" | "COMPLETED";

export function isSafety(inquiry: InquirySummary): boolean {
  return inquiry.safetyFlag === true || inquiry.ownerCheckReason === "SAFETY";
}

/** 서버의 진행 단계는 인수 후에도 그대로일 수 있어 안전 문의는 응대 주체까지 확인합니다. */
export function groupOf(inquiry: InquirySummary): InquiryGroup {
  if (inquiry.status !== "OWNER_CHECK") return inquiry.status;
  if (isSafety(inquiry)) {
    return inquiry.handler === "OWNER" ? "OWNER_HANDLING" : "OWNER_CHECK";
  }
  return inquiry.ownerCheckReason ? "OWNER_CHECK" : "AI_INTAKE";
}

export function needsOwnerCheck(inquiry: InquirySummary): boolean {
  return groupOf(inquiry) === "OWNER_CHECK";
}

/** 탭 건수를 센 뒤에만 사용합니다. 각 목록의 최신순은 그대로 유지합니다. */
export function splitSafety(items: InquirySummary[]) {
  const safety: InquirySummary[] = [];
  const regular: InquirySummary[] = [];
  for (const item of items) (isSafety(item) ? safety : regular).push(item);
  return { safety, regular };
}

/**
 * 접수 상세에서 '이 문의로 예약 잡기'를 보여 줄지 (프론트 3)
 * 사장님이 맡은 문의(확인 필요·직접 응대)이고, 종료되지 않았고, 살아 있는 예약이 없을 때만입니다.
 * 덕구가 상담 중인 문의는 덕구가 예약을 잡으므로 보여 주지 않습니다.
 */
export function canBookFromInquiry(inquiry: InquiryDetail): boolean {
  return (
    inquiry.businessId === "live" &&
    !inquiry.closed &&
    (inquiry.status === "OWNER_CHECK" || inquiry.status === "OWNER_HANDLING") &&
    (!inquiry.reservation || inquiry.reservation.status === "CANCELED")
  );
}

const IN_PROGRESS: InquiryGroup[] = ["AI_INTAKE", "OWNER_HANDLING"];

/** 탭에 보여 줄 문의만 고릅니다. 처리 완료는 '전체' 탭에서만 보입니다. */
export function filterByTab(
  inquiries: InquirySummary[],
  tab: InquiryTab,
): InquirySummary[] {
  if (tab === "ALL") return inquiries;
  if (tab === "OWNER_CHECK") return inquiries.filter(needsOwnerCheck);
  return inquiries.filter((i) => IN_PROGRESS.includes(groupOf(i)));
}

/** 탭별 건수. 홈 '확인할 일' 건수도 이 값의 OWNER_CHECK를 씁니다. */
export function countByTab(
  inquiries: InquirySummary[],
): Record<InquiryTab, number> {
  return {
    ALL: inquiries.length,
    OWNER_CHECK: filterByTab(inquiries, "OWNER_CHECK").length,
    IN_PROGRESS: filterByTab(inquiries, "IN_PROGRESS").length,
  };
}

/** 다른 업체 문의가 섞이지 않게 한 번 더 거릅니다. */
export function onlyBusiness<T extends { businessId: string }>(
  items: T[],
  businessId: string,
): T[] {
  return items.filter((item) => item.businessId === businessId);
}

export const OWNER_CHECK_REASON_LABEL: Record<OwnerCheckReason, string> = {
  REQUIRED_INFO_MISSING: "필수정보 확인",
  SAFETY: "안전 확인",
  CUSTOMER_REQUEST: "고객 상담 요청",
  SCHEDULE_CHANGE: "방문시간 변경",
  AI_HANDOFF: "덕구가 넘긴 문의",
};

export const STATUS_LABEL: Record<InquiryStatus, string> = {
  AI_INTAKE: "덕구 접수 중",
  OWNER_CHECK: "확인 필요",
  OWNER_HANDLING: "직접 응대 중",
  RESERVED: "예약 확정",
  COMPLETED: "처리 완료",
};

export const SOURCE_LABEL: Record<SummaryField["source"], string> = {
  CUSTOMER: "고객 설명",
  PHOTO: "사진",
  OWNER: "사장님 확인",
  MANUAL: "매뉴얼",
  NONE: "아직 없음",
};

/** 오늘 방문 예정 (홈 B01 '오늘 방문'). 시작 시각 순으로 정렬합니다. */
export function todayVisits(
  inquiries: InquirySummary[],
  now: number,
): InquirySummary[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = start.getTime() + 86_400_000;
  return inquiries
    .filter(
      (i) =>
        i.reservation !== undefined &&
        i.status !== "COMPLETED" &&
        i.reservation.startAt >= start.getTime() &&
        i.reservation.startAt < end,
    )
    .sort((a, b) => a.reservation!.startAt - b.reservation!.startAt);
}

/** 요약 값 표시. 미확인은 '미확인', 해석은 값 그대로 두고 화면에서 따로 표시합니다. */
export function displayValue(field: SummaryField): string {
  if (field.state === "UNCONFIRMED" || field.value === null) return "미확인";
  return field.value;
}

const PRODUCT_KEYS: SummaryField["key"][] = [
  "manufacturer",
  "model",
  "controllerModel",
  "boilerType",
  "errorCode",
  "expectedCause",
];

/** 접수 상세(B03)의 '제품 정보'와 '접수 정보'로 요약 항목을 나눕니다. */
export function splitSummary(fields: SummaryField[]): {
  product: SummaryField[];
  intake: SummaryField[];
} {
  return {
    product: fields.filter((f) => PRODUCT_KEYS.includes(f.key)),
    intake: fields.filter((f) => !PRODUCT_KEYS.includes(f.key)),
  };
}

/**
 * 사장님에게 '미확인'으로 알리지 않는 항목.
 * 보일러 종류는 가정용 가스보일러만 받기 때문에 따로 확인할 필요가 없습니다.
 * 값이 있거나 사진에서 읽은 값은 그대로 보여 주고, 비어 있을 때만 숨깁니다.
 */
export const QUIET_WHEN_MISSING: SummaryField["key"][] = ["boilerType"];

/**
 * 접수 상세 카드에서 '아직 못 받은 정보'를 한 줄로 묶습니다.
 * - 근거·충돌·이전 값이 없는 단순 미확인만 묶고, 나머지는 원래 줄로 보여 줍니다.
 * - 같은 이유끼리 모아서 이유 문장이 반복되지 않게 합니다.
 */
export function groupMissing(fields: SummaryField[]): {
  rows: SummaryField[];
  missing: {
    labels: string[];
    reasons: { reason: string; labels: string[] }[];
  };
} {
  const isSimpleMissing = (f: SummaryField) =>
    (f.state === "UNCONFIRMED" || f.value === null) &&
    f.state !== "INTERPRETATION" &&
    !f.evidence &&
    !f.officialErrorCode &&
    !f.conflict?.length &&
    !f.history?.length;

  const missingFields = fields.filter(
    (f) => isSimpleMissing(f) && !QUIET_WHEN_MISSING.includes(f.key),
  );
  const reasons: { reason: string; labels: string[] }[] = [];
  for (const f of missingFields) {
    if (!f.reason) continue;
    const found = reasons.find((r) => r.reason === f.reason);
    if (found) found.labels.push(f.label);
    else reasons.push({ reason: f.reason, labels: [f.label] });
  }
  return {
    rows: fields.filter((f) => !isSimpleMissing(f)),
    missing: { labels: missingFields.map((f) => f.label), reasons },
  };
}

/** 접수 정보 수정(B-14)에서 사장님이 고칠 수 있는 항목과 화면 문구 */
export const EDITABLE_FIELDS: {
  key: EditableFieldKey;
  label: string;
  placeholder: string;
  /** 어디서 보는지 알려 주는 짧은 안내 (두 모델명을 헷갈리지 않게) */
  where?: string;
}[] = [
  { key: "manufacturer", label: "제조사", placeholder: "예: 경동나비엔" },
  {
    key: "model",
    label: "본체 모델명",
    placeholder: "예: NCB353",
    where: "보일러 본체 옆이나 아래 명판에 적혀 있어요.",
  },
  {
    key: "controllerModel",
    label: "조절기 모델명",
    placeholder: "예: NR-40S",
    where: "실내 온도조절기 아래쪽에 적혀 있어요.",
  },
  { key: "errorCode", label: "오류코드", placeholder: "예: 03" },
  { key: "symptom", label: "증상", placeholder: "예: 온수가 나오지 않아요" },
];

export const MAX_FIELD_LENGTH = 255;

export type EditDraft = Record<EditableFieldKey, string>;

/** 수정 화면 입력칸의 처음 값. 미확인 항목은 빈칸으로 시작합니다. */
export function initialDraft(summary: SummaryField[]): EditDraft {
  const valueOf = (key: EditableFieldKey) =>
    summary.find((f) => f.key === key)?.value ?? "";
  return {
    manufacturer: valueOf("manufacturer"),
    model: valueOf("model"),
    controllerModel: valueOf("controllerModel"),
    errorCode: valueOf("errorCode"),
    symptom: valueOf("symptom"),
  };
}

/**
 * 입력칸에서 실제로 바뀐 항목만 골라 저장 요청을 만듭니다.
 * - 그대로인 항목은 보내지 않습니다. (원래 출처를 지키기 위해)
 * - 값이 있던 항목을 비우거나 너무 길게 쓰면 저장하지 않고 이유를 알려 줍니다.
 * - 미확인 항목은 비워 둬도 됩니다. (10/26 기준: 확인·수정을 강제하지 않음)
 */
export function collectChanges(
  summary: SummaryField[],
  draft: EditDraft,
): {
  changes: FieldChange[];
  errors: Partial<Record<EditableFieldKey, string>>;
} {
  const before = initialDraft(summary);
  const changes: FieldChange[] = [];
  const errors: Partial<Record<EditableFieldKey, string>> = {};
  for (const { key } of EDITABLE_FIELDS) {
    const value = draft[key].trim();
    if (value === before[key].trim()) continue;
    if (value === "") {
      errors[key] = "비워 둘 수 없어요. 원래 값으로 두려면 되돌려 주세요.";
    } else if (value.length > MAX_FIELD_LENGTH) {
      errors[key] = `${MAX_FIELD_LENGTH}자 이하로 입력해 주세요.`;
    } else {
      changes.push({ key, value });
    }
  }
  return { changes, errors };
}

// ── 직접 응대·덕구 재개·문의 종료 (FE-10 · B-15·B-16) ─────────────

/** 답장 한 번에 보낼 수 있는 글자 수 (서버 OwnerMessageRequest와 같음) */
export const MAX_MESSAGE_LENGTH = 2000;

/** 덕구에게 다시 맡길 수 없는 이유를 사장님에게 안내하는 문장 */
export const RESUME_BLOCKER_LABEL: Record<ResumeBlocker, string> = {
  SAFETY: "안전 신호가 남아 있어요. 고객과 직접 안전을 확인해 주세요.",
  REQUIRED_FIELD:
    "필수 정보(증상)가 아직 확인되지 않았어요. 접수 정보를 먼저 확인해 주세요.",
};

/**
 * 화면에서 미리 알 수 있는 재개 불가 이유. 버튼을 누르기 전에 안내하려고 씁니다.
 * 최종 판단은 서버가 하며, 서버가 막으면 서버가 준 이유를 그대로 보여 줍니다.
 */
export function resumeBlockersOf(inquiry: InquiryDetail): ResumeBlocker[] {
  const blockers: ResumeBlocker[] = [];
  if (inquiry.safetyFlag) blockers.push("SAFETY");
  if (
    inquiry.summary.some(
      (f) =>
        f.required &&
        f.key === "symptom" &&
        (f.state === "UNCONFIRMED" || f.value === null),
    )
  ) {
    blockers.push("REQUIRED_FIELD");
  }
  return blockers;
}

/** 지금 할 수 있는 응대 동작. 화면은 이 값만 보고 버튼을 보여 줍니다. */
export type HandlingActions = {
  canTakeOver: boolean;
  canReply: boolean;
  canResume: boolean;
  canClose: boolean;
};

export function handlingActionsOf(inquiry: InquiryDetail): HandlingActions {
  if (inquiry.closed) {
    return {
      canTakeOver: false,
      canReply: false,
      canResume: false,
      canClose: false,
    };
  }
  const owner = inquiry.handler === "OWNER";
  // 덕구가 응대 중이어도 '확인 필요' 단계면 사장님이 확인을 마친 뒤 덕구에게 돌려줄 수 있어요.
  const waitingOwner = inquiry.status === "OWNER_CHECK";
  return {
    canTakeOver: !owner,
    canReply: owner,
    canResume: owner || waitingOwner,
    canClose: true,
  };
}
