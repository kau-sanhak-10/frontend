import { ApiError, requestApi } from "./api.ts";
import { getCustomerVisitInfo, readCustomerAddresses } from "./customer-api.ts";
import {
  BookingStateChangedError,
  isVisitSlot,
  readAvailableVisits,
  readBookingResult,
  type VisitSlot,
} from "./customer-booking.ts";
import { asRecord, validId, validTimestamp } from "./customer-verification.ts";

function access(id: number, token: string) {
  if (!Number.isSafeInteger(id) || id <= 0 || !/^inq_[^\s]+$/.test(token))
    throw new Error("문의 접근 권한을 확인해 주세요.");
  return {
    path: `/api/v1/customer/inquiries/${id}`,
    headers: { Authorization: `Bearer ${token}` },
  };
}

async function checkBookingStage(
  id: number,
  token: string,
  signal?: AbortSignal,
  rechecking = false,
) {
  const timeout = AbortSignal.timeout(8000);
  const latest = await getCustomerVisitInfo(
    id,
    token,
    signal ? AbortSignal.any([signal, timeout]) : timeout,
  );
  if (latest.reservationId) {
    // 결과를 받지 못한 확정 요청은 같은 키로 서버 결과를 재확인할 수 있어야 한다.
    if (rechecking) return;
    throw new ApiError(409, "RESERVATION_ALREADY_EXISTS", "", {
      reservationId: latest.reservationId,
    });
  }
  if (latest.bookingStage === "owner-review")
    throw new ApiError(409, "OWNER_HANDLING", "");
  if (
    latest.bookingStage !== "candidate" ||
    !latest.coordinates ||
    !latest.visit.phone
  )
    throw new BookingStateChangedError();
}

// DS-04 5.2 계약. 화면 예시에서 호출하지 않으며 FE-14에서 실제 서버와 통합 검증한다.
export async function getAvailableVisits(
  id: number,
  token: string,
  from: string,
  signal?: AbortSignal,
) {
  const { path, headers } = access(id, token);
  if (
    !/^\d{4}-\d\d-\d\d$/.test(from) ||
    !Number.isFinite(Date.parse(`${from}T00:00:00Z`)) ||
    new Date(`${from}T00:00:00Z`).toISOString().slice(0, 10) !== from
  )
    throw new Error("조회할 날짜를 확인해 주세요.");
  await checkBookingStage(id, token, signal);
  return readAvailableVisits(
    await requestApi(`${path}/available-slots?from=${from}&days=3`, {
      headers,
      signal,
    }),
  );
}

export async function confirmCustomerVisit(
  id: number,
  token: string,
  selected: VisitSlot,
  idempotencyKey: string,
  signal?: AbortSignal,
  rechecking = false,
) {
  const { path, headers } = access(id, token);
  if (
    !isVisitSlot(selected) ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      idempotencyKey,
    )
  )
    throw new Error("예약 요청 식별자를 확인해 주세요.");
  await checkBookingStage(id, token, signal, rechecking);
  // 선택값만으로 예약 확정 여부를 판단하지 않는다. 같은 요청 재시도에는 같은 키를 쓴다.
  return readBookingResult(
    await requestApi(`${path}/reservations`, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify({ startAt: selected.startAt }),
      signal,
    }),
    true,
  );
}

function reservationAccess(reservationId: number, token: string) {
  if (!validId(reservationId) || !/^(inq|cus)_[A-Za-z0-9_-]+$/.test(token))
    throw new Error("예약 접근을 확인해 주세요.");
  return {
    path: `/api/v1/customer/reservations/${reservationId}`,
    headers: { Authorization: `Bearer ${token}` },
  };
}

export const reservationChangeLabels = {
  REQUESTED: "변경 요청 접수",
  PROPOSED: "사장님 시간 제안",
  ACCEPTED: "수락 · 최종 확인 중",
  APPLIED: "변경 확정",
  REJECTED: "제안 거절",
  FAILED: "변경 실패",
  EXPIRED: "제안 만료",
  CLOSED: "변경 요청 종료",
};

function readReservationChange(value: unknown) {
  const raw = asRecord(value);
  if (
    !validId(raw.changeId) ||
    typeof raw.status !== "string" ||
    !Object.hasOwn(reservationChangeLabels, raw.status)
  )
    throw new Error("예약 변경 상태를 확인할 수 없어요.");
  const proposed = asRecord(raw.proposed ?? {});
  return {
    id: raw.changeId,
    status: raw.status as keyof typeof reservationChangeLabels,
    note: typeof raw.requestNote === "string" ? raw.requestNote : null,
    proposed: isVisitSlot(proposed) ? proposed : null,
    proposedAddress:
      typeof proposed.address === "string" ? proposed.address : null,
    expiresAt: validTimestamp(raw.expiresAt) ? raw.expiresAt : null,
  };
}

export async function getCustomerReservation(
  reservationId: number,
  token: string,
  signal: AbortSignal,
) {
  const { path, headers } = reservationAccess(reservationId, token);
  const raw = asRecord(await requestApi(path, { headers, signal }));
  if (raw.reservationId !== reservationId || typeof raw.address !== "string")
    throw new Error("예약 상세를 확인하지 못했어요.");
  return {
    ...readBookingResult(raw),
    address: raw.address,
    contactPhone:
      typeof raw.contactPhone === "string" &&
      /^[0-9+() -]{7,20}$/.test(raw.contactPhone)
        ? raw.contactPhone
        : null,
    activeChange:
      raw.activeChange == null ? null : readReservationChange(raw.activeChange),
  };
}

export async function getCustomerReservationChanges(
  reservationId: number,
  token: string,
  signal: AbortSignal,
) {
  const { path, headers } = reservationAccess(reservationId, token);
  const raw = asRecord(
    await requestApi(`${path}/changes`, { headers, signal }),
  );
  if (raw.reservationId !== reservationId || !Array.isArray(raw.changes))
    throw new Error("예약 변경 이력을 확인하지 못했어요.");
  return raw.changes.map(readReservationChange);
}

export type ReservationAddressChange = {
  address: string;
  addressDetail?: string;
  lat: number;
  lng: number;
};

export async function searchReservationAddresses(
  reservationId: number,
  token: string,
  input: string,
  signal: AbortSignal,
) {
  const { path, headers } = reservationAccess(reservationId, token);
  const query = input.trim();
  if (!query || query.length > 100)
    throw new Error("주소 검색어를 확인해 주세요.");
  return readCustomerAddresses(
    await requestApi(`${path}/addresses?${new URLSearchParams({ query })}`, {
      headers,
      signal,
    }),
  );
}

export async function actOnCustomerReservation(
  detail: { reservationId: number; version: number },
  token: string,
  action:
    | {
        type: "request";
        note: string;
        addressChange?: ReservationAddressChange;
      }
    | { type: "accept" | "reject"; changeId: number }
    | { type: "cancel" },
  signal: AbortSignal,
) {
  const { path, headers } = reservationAccess(detail.reservationId, token);
  if (!Number.isSafeInteger(detail.version) || detail.version < 0)
    throw new Error("예약 최신 상태를 먼저 확인해 주세요.");
  const baseVersion = detail.version;
  let suffix: string;
  let body: unknown;
  if (action.type === "request") {
    const requestNote = action.note.trim();
    if ((!requestNote && !action.addressChange) || requestNote.length > 255)
      throw new Error("희망 시간이나 변경 사유를 255자 이내로 입력해 주세요.");
    suffix = "change-requests";
    body = { requestNote, baseVersion, addressChange: action.addressChange };
  } else if (action.type === "cancel") {
    suffix = "cancel";
    body = { version: baseVersion };
  } else {
    if (!validId(action.changeId))
      throw new Error("변경 제안을 확인해 주세요.");
    suffix = `changes/${action.changeId}/${action.type}`;
    body = action.type === "accept" ? { baseVersion } : undefined;
  }
  await requestApi(`${path}/${suffix}`, {
    method: "POST",
    headers:
      body === undefined
        ? headers
        : { ...headers, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  return getCustomerReservation(detail.reservationId, token, signal);
}
