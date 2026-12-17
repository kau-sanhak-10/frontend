// 백엔드 응답(BE-04·BE-07)을 사장님 화면이 쓰는 모양으로 바꿉니다.
// 화면 코드는 목업과 같은 타입만 보면 되도록, 서버 이름·구조 차이는 이 파일에서만 다룹니다.
// 서버 형식 출처: backend OwnerInquiryListResponse · OwnerInquiryDetailResponse ·
// MessagesResponse · OwnerHomeResponse · IntakeLinkResponse (develop, 11/9 기준)
import { maskPhone } from "../owner-auth/phone.ts";
import { QUIET_WHEN_MISSING } from "./rules.ts";
import type {
  AiManualGuide,
  BookingPrefill,
  EditableFieldKey,
  FieldHistoryItem,
  HandoffRequestInfo,
  InquiryDetail,
  InquiryMessage,
  InquiryPhoto,
  InquiryStatus,
  InquirySummary,
  IntakeLink,
  OfficialErrorCode,
  OwnerCheckReason,
  SummaryField,
  SummarySource,
} from "./types";

// ── 서버가 보내는 모양 ─────────────────────────────

export type ServerInquiryStatus =
  | "COLLECTING"
  | "SCHEDULING"
  | "OWNER_CHECK"
  | "BOOKED"
  | "UNSERVICEABLE"
  | "CLOSED";
export type ServerHandlerMode = "AI" | "OWNER";
export type ServerWorkCategory =
  "INSPECTION" | "REPAIR" | "LEAK" | "REPLACEMENT";
type ServerFieldSource = "CUSTOMER" | "PHOTO" | "OWNER";
type ServerFieldStatus = "CONFIRMED" | "UNCONFIRMED";

export type ServerListItem = {
  inquiryId: number;
  status: ServerInquiryStatus;
  handlerMode: ServerHandlerMode;
  safetyFlag: boolean;
  ownerCheckReason: OwnerCheckReason | null;
  customerName: string | null;
  address: string | null;
  workCategory: ServerWorkCategory | null;
  symptom: string | null;
  lastMessage: { sender: string; preview: string | null } | null;
  createdAt: string;
};

export type ServerListPage = {
  content: ServerListItem[];
  page: number;
  isLast: boolean;
};

export type ServerTodayVisit = {
  customerName: string | null;
  workCategory: ServerWorkCategory | null;
  reservationId: number;
  inquiryId: number | null;
  status: string;
  startAt: string;
  endAt: string;
  address: string | null;
};

export type ServerHome = { todayVisits: ServerTodayVisit[] };

type ServerFieldHistory = {
  value: string | null;
  source: ServerFieldSource | null;
  createdAt: string;
};

export type ServerFieldDetail = {
  fieldKey: string;
  required: boolean;
  value: string | null;
  source: ServerFieldSource | null;
  status: ServerFieldStatus;
  unconfirmedReason: string | null;
  photoId: number | null;
  messageId: number | null;
  updatedAt: string | null;
  history: ServerFieldHistory[];
};

export type ServerDetail = {
  inquiryId: number;
  status: ServerInquiryStatus;
  handlerMode: ServerHandlerMode;
  safetyFlag: boolean;
  ownerCheckReason: OwnerCheckReason | null;
  version: number;
  visitInfo: {
    name: string | null;
    /** 예약 폼을 채울 때만 씁니다. 화면에는 보여 주지 않습니다. */
    phone?: string | null;
    address: string | null;
    addressDetail?: string | null;
    accessNote?: string | null;
    lat?: number | null;
    lng?: number | null;
    workCategory: ServerWorkCategory | null;
  } | null;
  fields: ServerFieldDetail[];
  officialErrorCode?: OfficialErrorCode | null;
  aiSummary: {
    summary: string | null;
    decidedAt: string | null;
    conflicts?: unknown;
    /** AI 해석. ERROR_CODE_TABLE은 AI 매뉴얼 표에서 찾은 오류코드 안내입니다. */
    interpretations?: unknown;
    nextAction?: string | null;
    nextActionReason?: string | null;
  } | null;
  photos: { photoId: number; messageId: number | null }[];
  /** 고객의 직접 상담·전화 회신 요청 (최근 것부터) */
  handoffRequests?: ServerHandoff[];
  reservation: {
    reservationId: number;
    status: string;
    startAt: string;
    endAt: string;
  } | null;
  createdAt: string;
};

/** 고객의 사람 응대 요청 (OwnerHandoffResponse) */
export type ServerHandoff = {
  handoffId: number;
  requestType: "DIRECT_CHAT" | "CALLBACK";
  name: string | null;
  phone: string | null;
  status: "WAITING" | "IN_PROGRESS" | "DONE";
};

/** 직접 응대 시작·덕구 재개 결과 (HandlerChangeResponse) */
export type ServerHandlerChange = {
  inquiryId: number;
  handlerMode: ServerHandlerMode;
  status: ServerInquiryStatus;
  version: number;
};

/** 문의 종료 결과 (CloseInquiryResponse) */
export type ServerClose = {
  inquiryId: number;
  status: ServerInquiryStatus;
  version: number;
  reservationKept: boolean;
  reservationId: number | null;
};

export type ServerMessage = {
  messageId: number;
  sender: "CUSTOMER" | "AI" | "OWNER";
  content: string | null;
  photoIds: number[];
  deliveryStatus?: "PENDING" | "SENT" | "FAILED";
  createdAt: string;
};

/** 사진 보기용 짧은 유효기간 주소 (BE-06) */
export type ServerPhotoUrl = {
  photoId: number;
  url: string | null;
  expiresAt: string;
};

export type ServerIntakeLink = {
  status: string;
  url: string | null;
  businessName: string | null;
};

// ── 바꾸는 규칙 ─────────────────────────────

const WORK_LABEL: Record<ServerWorkCategory, string> = {
  INSPECTION: "점검",
  REPAIR: "수리",
  LEAK: "누수",
  REPLACEMENT: "보일러 교체",
};

/** 서버 항목 이름 → 화면 항목 이름. 모르는 항목은 화면에 보이지 않습니다. */
const FIELD_KEY: Record<string, { key: SummaryField["key"]; label: string }> = {
  manufacturer: { key: "manufacturer", label: "제조사" },
  model: { key: "model", label: "본체 모델명" },
  controller_model: { key: "controllerModel", label: "조절기 모델명" },
  boiler_type: { key: "boilerType", label: "보일러 종류" },
  error_code: { key: "errorCode", label: "오류코드" },
  symptom: { key: "symptom", label: "증상" },
};

/** 화면 항목 이름 → 서버에 보낼 항목 이름 (수정 저장용) */
export const SERVER_FIELD_KEY: Record<EditableFieldKey, string> = {
  manufacturer: "manufacturer",
  model: "model",
  controllerModel: "controller_model",
  errorCode: "error_code",
  symptom: "symptom",
};

// 서버가 보내는 미확인 이유 5가지 (백엔드 AiAnalysisStore)
const UNCONFIRMED_REASON: Record<string, string> = {
  NOT_PROVIDED: "아직 고객이 알려 주지 않았어요.",
  CONFLICT: "서로 다른 값이 있어 확인이 필요해요.",
  CUSTOMER_UNSURE: "고객이 잘 모르겠다고 했어요.",
  PHOTO_UNREADABLE: "사진에서 읽지 못했어요.",
  ASK_LIMIT_REACHED: "여러 번 물어도 답을 받지 못했어요.",
};
// 새 이유가 추가돼도 영어 코드가 화면에 나오지 않게 합니다.
const UNCONFIRMED_FALLBACK = "아직 확인하지 못했어요.";

const time = (iso: string) => Date.parse(iso);

/**
 * 서버 상태 + 응대 주체 → 화면 상태
 * - 정보 수집·시간 선택 중: 덕구가 응대하면 '덕구 접수 중', 사장님이 넘겨받았으면 '직접 응대 중'
 * - 서비스 불가·종료는 '처리 완료' 묶음으로 봅니다.
 */
export function mapStatus(
  status: ServerInquiryStatus,
  handlerMode: ServerHandlerMode,
): InquiryStatus {
  if (status === "OWNER_CHECK") return "OWNER_CHECK";
  if (status === "BOOKED") return "RESERVED";
  if (status === "CLOSED" || status === "UNSERVICEABLE") return "COMPLETED";
  return handlerMode === "OWNER" ? "OWNER_HANDLING" : "AI_INTAKE";
}

/** 목록에서는 고객 이름을 가립니다. (예: 김민수 → 김○○) */
export function maskName(name: string | null): string {
  const first = name?.trim().at(0);
  return first ? `${first}○○` : "고객";
}

function titleOf(
  symptom: string | null,
  work: ServerWorkCategory | null,
): string {
  if (symptom?.trim()) return symptom.trim();
  if (work) return `${WORK_LABEL[work]} 문의`;
  return "새 문의";
}

/** 사장님 확인 단계에서 카드에 보여 줄 '사장님이 할 일' 문장 */
const OWNER_CHECK_NOTE: Record<OwnerCheckReason, string> = {
  SAFETY: "안전 신호가 있어 덕구가 접수를 멈췄어요.",
  AI_HANDOFF: "덕구가 판단하지 못해 넘긴 문의예요. 접수 내용을 확인해 주세요.",
  REQUIRED_INFO_MISSING:
    "증상 정보가 부족해요. 접수 내용을 보고 보완해 주세요.",
  CUSTOMER_REQUEST: "고객이 사장님과 직접 상담을 원해요.",
  SCHEDULE_CHANGE: "고객이 방문시간 변경을 요청했어요.",
};

const SENDER_LABEL: Record<string, string> = {
  CUSTOMER: "고객",
  AI: "덕구",
  OWNER: "나",
};

// 서버는 마지막 메시지를 앞 50자까지만 줍니다. (OwnerInquiryListResponse.PREVIEW_LENGTH)
const PREVIEW_LENGTH = 50;

/**
 * 목록·홈 카드 설명
 * - 사장님 확인 단계: 고객에게 보낸 말 대신 사장님이 할 일을 보여 줍니다.
 * - 그 밖의 단계: 누가 보낸 말인지 붙이고, 잘린 미리보기는 '…'로 끝냅니다.
 */
export function listNote(item: ServerListItem): string {
  if (item.safetyFlag) return OWNER_CHECK_NOTE.SAFETY;
  if (item.status === "OWNER_CHECK" && item.ownerCheckReason) {
    return OWNER_CHECK_NOTE[item.ownerCheckReason];
  }
  const preview = item.lastMessage?.preview?.trim();
  if (!preview) return "";
  const cut = [...preview].length >= PREVIEW_LENGTH ? `${preview}…` : preview;
  const sender = SENDER_LABEL[item.lastMessage?.sender ?? ""];
  return sender ? `${sender}: ${cut}` : cut;
}

/** 목록 한 건 */
export function mapListItem(item: ServerListItem): InquirySummary {
  const status = mapStatus(item.status, item.handlerMode);
  return {
    id: String(item.inquiryId),
    // 서버가 로그인한 업체 문의만 주므로, 화면 거르기용 값은 하나로 둡니다.
    businessId: "live",
    customerLabel: maskName(item.customerName),
    title: titleOf(item.symptom, item.workCategory),
    receivedAt: time(item.createdAt),
    status,
    handler: item.handlerMode,
    safetyFlag: item.safetyFlag,
    ownerCheckReason: item.ownerCheckReason ?? undefined,
    note: listNote(item),
    // 목록 응답에는 항목별 확인 여부가 없습니다. 상세에서 보여 줍니다.
    unconfirmedLabels: [],
  };
}

function visitReservation(visit: ServerTodayVisit) {
  return {
    id: visit.reservationId,
    status: visit.status,
    startAt: time(visit.startAt),
    endAt: time(visit.endAt),
    address: visit.address ?? "주소 미확인",
  };
}

// 전화로 등록한 방문은 문의 번호가 없다. 홈 타임라인은 예약을 기준으로 만든다.
export function homeVisits(
  inquiries: InquirySummary[],
  visits: ServerTodayVisit[],
) {
  const byId = new Map(inquiries.map((i) => [i.id, i]));
  return visits
    .filter((v) => v.status !== "CANCELED")
    .map((v) => {
      const inquiry = byId.get(String(v.inquiryId));
      return {
        id: String(v.reservationId),
        customerLabel: inquiry?.customerLabel ?? maskName(v.customerName),
        title:
          inquiry?.title ??
          (v.workCategory ? WORK_LABEL[v.workCategory] : "방문 예약"),
        reservation: visitReservation(v),
      };
    })
    .sort((a, b) => a.reservation.startAt - b.reservation.startAt);
}

export function mergeTodayVisits(
  inquiries: InquirySummary[],
  visits: ServerTodayVisit[],
): InquirySummary[] {
  return inquiries.map((inquiry) => {
    const visit = visits.find((v) => String(v.inquiryId) === inquiry.id);
    if (!visit) return inquiry;
    return {
      ...inquiry,
      reservation: visitReservation(visit),
    };
  });
}

function sourceOf(source: ServerFieldSource | null): SummarySource {
  return source ?? "NONE";
}

function mapOfficialErrorCode(
  info: ServerDetail["officialErrorCode"],
): OfficialErrorCode {
  const unknown = { status: "UNCONFIRMED" } as const;
  if (info?.status !== "MATCHED" || !info.manual) return unknown;
  const { productName, documentName, documentVersion, page, sourceUrl } =
    info.manual;
  if (
    ![info.title, productName, documentName, documentVersion].every(
      (s) => typeof s === "string" && s.trim(),
    ) ||
    (info.description != null && typeof info.description !== "string") ||
    !Number.isInteger(page) ||
    page < 1 ||
    typeof sourceUrl !== "string" ||
    !/^https:\/\//i.test(sourceUrl)
  )
    return unknown;
  try {
    const url = new URL(sourceUrl);
    if (url.username || url.password) return unknown;
    return { ...info, manual: { ...info.manual, sourceUrl: url.href } };
  } catch {
    return unknown;
  }
}

function mapField(
  field: ServerFieldDetail,
  messages: ServerMessage[],
): SummaryField | null {
  const known = FIELD_KEY[field.fieldKey];
  if (!known) return null;
  const unconfirmed = field.status === "UNCONFIRMED" || field.value === null;
  const quote = messages.find((m) => m.messageId === field.messageId)?.content;
  const history: FieldHistoryItem[] = field.history.map((h) => ({
    value: h.value,
    source: sourceOf(h.source),
    changedAt: time(h.createdAt),
  }));
  return {
    key: known.key,
    label: known.label,
    value:
      unconfirmed && field.unconfirmedReason === "CONFLICT"
        ? null
        : field.value,
    source: sourceOf(field.source),
    state: unconfirmed ? "UNCONFIRMED" : "CONFIRMED",
    required: field.required,
    reason: unconfirmed
      ? field.unconfirmedReason
        ? (UNCONFIRMED_REASON[field.unconfirmedReason] ?? UNCONFIRMED_FALLBACK)
        : undefined
      : undefined,
    evidence:
      field.photoId !== null
        ? { type: "PHOTO", photoId: String(field.photoId) }
        : field.messageId !== null && quote
          ? { type: "MESSAGE", messageId: String(field.messageId), quote }
          : undefined,
    history,
  };
}

function mapConflict(
  field: ServerFieldDetail,
  detail: ServerDetail,
  messages: ServerMessage[],
): SummaryField["conflict"] {
  const conflicts = detail.aiSummary?.conflicts;
  if (
    field.status !== "UNCONFIRMED" ||
    field.unconfirmedReason !== "CONFLICT" ||
    field.source === "OWNER" ||
    !Array.isArray(conflicts)
  )
    return undefined;

  const candidates: unknown = conflicts.find(
    (conflict) => conflict?.fieldKey === field.fieldKey,
  )?.candidates;
  if (!Array.isArray(candidates)) return undefined;

  const mapped: NonNullable<SummaryField["conflict"]> = [];
  for (const candidate of candidates) {
    const source: unknown = candidate?.source;
    const value: unknown = candidate?.value;
    if (
      (source !== "CUSTOMER" && source !== "PHOTO" && source !== "OWNER") ||
      typeof value !== "string" ||
      !value.trim()
    )
      continue;
    const photo = detail.photos.find(
      (p) => p.photoId === candidate.evidence?.photoId,
    );
    const message = messages.find(
      (m) => m.messageId === candidate.evidence?.messageId,
    );
    mapped.push({
      value: value.trim(),
      source,
      evidence: photo
        ? { type: "PHOTO", photoId: String(photo.photoId) }
        : message?.content
          ? {
              type: "MESSAGE",
              messageId: String(message.messageId),
              quote: message.content,
            }
          : undefined,
    });
  }
  return new Set(mapped.map(({ value }) => value)).size > 1
    ? mapped
    : undefined;
}

export function mapMessage(m: ServerMessage): InquiryMessage {
  return {
    id: String(m.messageId),
    from: m.sender === "AI" ? "DUKGU" : m.sender,
    text: m.content ?? undefined,
    photoIds: m.photoIds.map(String),
    sentAt: time(m.createdAt),
    delivery: m.deliveryStatus,
  };
}

/** 끝나지 않은 요청 중 가장 최근 것 하나 (서버는 최근 것부터 줍니다) */
function activeHandoffOf(
  handoffs: ServerHandoff[] | undefined,
): HandoffRequestInfo | undefined {
  const active = handoffs?.find((h) => h.status !== "DONE");
  if (!active || active.status === "DONE") return undefined;
  return {
    id: String(active.handoffId),
    type: active.requestType,
    status: active.status,
    name: active.name ?? undefined,
    phone: active.phone ?? undefined,
  };
}

/** 표 코드와 고객 표기를 같은 키로: E003·03·E0 03 → "3" (AI manual_guide.normalize_code와 같은 규칙) */
export function errorCodeKey(code: string): string {
  const key = code
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/^(?:ER|E)(?=\d+$)/, "");
  return /^\d+$/.test(key) ? key.replace(/^0+/, "") || "0" : key;
}

const modelKey = (model: string) =>
  model
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[\s()/._·-]/g, "");

/**
 * AI가 보낸 오류코드 안내 중 지금 오류코드(와 본체 모델)에 맞는 것 하나를 고릅니다.
 * - 사장님이 오류코드나 본체 모델을 고쳐 덕구가 찾은 때와 달라졌으면 보여 주지 않습니다.
 */
export function pickAiManualGuide(
  interpretations: unknown,
  errorCode: string,
  model?: string | null,
): AiManualGuide | undefined {
  if (!Array.isArray(interpretations)) return undefined;
  const code = errorCodeKey(errorCode);
  for (const item of [...interpretations].reverse()) {
    if (!item || typeof item !== "object") continue;
    const { kind, text, reference } = item as {
      kind?: unknown;
      text?: unknown;
      reference?: { model?: unknown; sources?: unknown } | null;
    };
    if (kind !== "ERROR_CODE_TABLE" || typeof text !== "string") continue;
    const shown = /설명서를 보면 (.+?) 표시는/.exec(text)?.[1];
    if (!shown || errorCodeKey(shown) !== code) continue;
    const guideModel =
      typeof reference?.model === "string" ? reference.model : "";
    if (
      model &&
      guideModel &&
      !modelKey(model).startsWith(modelKey(guideModel))
    )
      continue;
    return {
      text: text.trim(),
      model: guideModel,
      sources: typeof reference?.sources === "string" ? reference.sources : "",
    };
  }
  return undefined;
}

/**
 * 덕구가 고객에게 보낸 메시지에서 오류코드 안내를 찾습니다. (pickAiManualGuide의 보조)
 * 서버는 '가장 최근' 분석 결과의 해석만 내려 주는데, AI는 안내를 처음 보낸 차례에만 해석을 붙입니다.
 * 그 뒤 고객이 더 말하면 해석이 비므로, 대화에 남은 안내 문장으로 대신 보여 줍니다.
 * 메시지에는 근거 매뉴얼 쪽이 없어서 sources는 비워 둡니다.
 */
export function pickAiManualGuideFromMessages(
  messages: ServerMessage[],
  errorCode: string,
): AiManualGuide | undefined {
  const code = errorCodeKey(errorCode);
  for (const message of [...messages].reverse()) {
    if (message.sender !== "AI" || !message.content) continue;
    const start = message.content.indexOf("설명서를 보면 ");
    if (start < 0) continue;
    const block = message.content.slice(start).split("\n\n")[0].trim();
    const shown = /^설명서를 보면 (.+?) 표시는/.exec(block)?.[1];
    if (!shown || errorCodeKey(shown) !== code) continue;
    return { text: block, model: "", sources: "" };
  }
  return undefined;
}

/**
 * 고객에게 보낸 안내 문장을 사장님 화면용 줄로 바꿉니다.
 * - "사장님께 문의하세요"로 끝나는 줄은 사장님에게는 필요 없어 뺍니다.
 * - "먼저 이렇게 해 보세요."는 고객에게 안내한 조치라는 걸 알 수 있게 바꿉니다.
 */
export function ownerGuideLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !/사장님께 문의하세요\.?$/.test(line))
    .map((line) =>
      line === "먼저 이렇게 해 보세요." ? "고객에게 안내한 조치" : line,
    );
}

/** 상세 + 대화 → 접수 상세 */
export function mapDetail(
  detail: ServerDetail,
  messages: ServerMessage[],
): InquiryDetail {
  const status = mapStatus(detail.status, detail.handlerMode);
  const summary = detail.fields
    .map((f) => {
      const mapped = mapField(f, messages);
      if (mapped) mapped.conflict = mapConflict(f, detail, messages);
      if (mapped?.key === "errorCode" && mapped.value) {
        mapped.officialErrorCode = mapOfficialErrorCode(
          mapped.state === "CONFIRMED" ? detail.officialErrorCode : null,
        );
        if (mapped.officialErrorCode?.status !== "MATCHED") {
          const model = detail.fields.find(
            (m) => m.fieldKey === "model" && m.status === "CONFIRMED",
          )?.value;
          mapped.aiManualGuide =
            pickAiManualGuide(
              detail.aiSummary?.interpretations,
              mapped.value,
              model,
            ) ?? pickAiManualGuideFromMessages(messages, mapped.value);
        }
      }
      return mapped;
    })
    .filter((f): f is SummaryField => f !== null);
  const symptom = summary.find(
    (f) => f.key === "symptom" && f.state === "CONFIRMED",
  )?.value;
  const firstCustomer = messages.find(
    (m) => m.sender === "CUSTOMER" && m.content,
  );
  const updates = detail.fields
    .map((f) => (f.updatedAt ? time(f.updatedAt) : 0))
    .filter((t) => t > 0);
  // 보기용 주소는 live-api.ts가 사진마다 따로 받아 채웁니다.
  const photos: InquiryPhoto[] = detail.photos.map((p, i) => ({
    id: String(p.photoId),
    url: "",
    alt: `고객 사진 ${i + 1}`,
  }));
  const address = detail.visitInfo?.address ?? null;
  const { phone, workCategory, requestedTime } = mapBookingPrefill(
    detail,
    messages,
  );

  return {
    id: String(detail.inquiryId),
    businessId: "live",
    customerLabel: maskName(detail.visitInfo?.name ?? null),
    title: titleOf(symptom ?? null, detail.visitInfo?.workCategory ?? null),
    receivedAt: time(detail.createdAt),
    status,
    ownerCheckReason: detail.ownerCheckReason ?? undefined,
    note:
      detail.aiSummary?.summary ??
      (status === "OWNER_CHECK" && detail.aiSummary?.nextAction === null
        ? (detail.aiSummary.nextActionReason ?? "")
        : ""),
    unconfirmedLabels: summary
      .filter(
        (f) =>
          !f.required &&
          f.state === "UNCONFIRMED" &&
          !QUIET_WHEN_MISSING.includes(f.key),
      )
      .map((f) => f.label),
    thumbnailPhotoId: photos[0]?.id,
    reservation: detail.reservation
      ? {
          id: detail.reservation.reservationId,
          status: detail.reservation.status,
          startAt: time(detail.reservation.startAt),
          endAt: time(detail.reservation.endAt),
          address: address ?? "주소 미확인",
        }
      : undefined,
    maskedPhone:
      phone && /^01\d{8,9}$/.test(phone) ? maskPhone(phone) : undefined,
    workCategory,
    hasVisitInfo: !!(
      detail.visitInfo?.name &&
      detail.visitInfo.phone &&
      address &&
      Number.isFinite(detail.visitInfo.lat) &&
      Number.isFinite(detail.visitInfo.lng)
    ),
    requestedTime,
    customerDescription: firstCustomer?.content ?? "",
    visitAddress: address
      ? [address, detail.visitInfo?.addressDetail].filter(Boolean).join(" ")
      : undefined,
    summary,
    // 항목이 하나도 정리되지 않았으면 요약이 없는 것으로 봅니다. 대화·사진은 그대로 보여 줍니다.
    summaryUpdatedAt: updates.length ? Math.max(...updates) : null,
    photos,
    messages: messages.map(mapMessage),
    version: detail.version,
    handler: detail.handlerMode,
    closed: detail.status === "CLOSED",
    safetyFlag: detail.safetyFlag,
    activeHandoff: activeHandoffOf(detail.handoffRequests),
  };
}

/** 고객이 남긴 희망 방문시간 메시지의 머리말 (고객 화면 visit.tsx와 같아야 합니다) */
export const VISIT_REQUEST_PREFIX = "방문시간 상담 요청:";

const requestDay = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "long",
  day: "numeric",
  weekday: "short",
});

/** "2026-12-18 · 오후" → "12월 18일 (금) 오후". 모양이 다르면 받은 글자를 그대로 둡니다. */
export function formatVisitRequest(text: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})(?:\s*·\s*(.+))?$/.exec(text.trim());
  const time = match ? Date.parse(`${match[1]}T12:00:00+09:00`) : NaN;
  if (!match || !Number.isFinite(time)) return text.trim();
  const parts = requestDay.formatToParts(time);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  const day = `${part("month")} ${part("day")}일 (${part("weekday")})`;
  return match[2] ? `${day} ${match[2].trim()}` : day;
}

/**
 * 문의 → 수동 예약 폼 미리 채우기 (프론트 3)
 * 희망 시간은 날짜칸에 넣지 않고 글자로만 보여 줍니다. 최종 시간은 사장님이 고릅니다.
 */
export function mapBookingPrefill(
  detail: ServerDetail,
  messages: ServerMessage[],
): BookingPrefill {
  const info = detail.visitInfo;
  const text = (value: string | null | undefined) =>
    value?.trim() ? value.trim() : undefined;
  const coordinate = (value: number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value) ? value : undefined;
  const request = [...messages]
    .reverse()
    .find(
      (m) =>
        m.sender === "CUSTOMER" &&
        m.content?.trim().startsWith(VISIT_REQUEST_PREFIX),
    );
  const lat = coordinate(info?.lat);
  const lng = coordinate(info?.lng);
  const address = text(info?.address);
  return {
    inquiryId: detail.inquiryId,
    closed: detail.status === "CLOSED" || detail.status === "UNSERVICEABLE",
    hasReservation:
      !!detail.reservation && detail.reservation.status !== "CANCELED",
    name: text(info?.name),
    phone: text(info?.phone)?.replace(/[ -]/g, ""),
    address,
    addressDetail: text(info?.addressDetail),
    location:
      address && lat !== undefined && lng !== undefined
        ? { address, lat, lng }
        : undefined,
    workCategory: info?.workCategory ?? undefined,
    requestedTime: request?.content
      ? formatVisitRequest(
          request.content.trim().slice(VISIT_REQUEST_PREFIX.length),
        )
      : undefined,
  };
}

/** 접수 링크 (B-11) */
export function mapIntakeLink(link: ServerIntakeLink): IntakeLink {
  if (link.status === "READY" && link.url && link.businessName) {
    return { status: "READY", url: link.url, businessName: link.businessName };
  }
  return link.status === "READY"
    ? { status: "ERROR" }
    : { status: "NOT_ISSUED" };
}
