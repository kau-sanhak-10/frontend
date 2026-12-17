// 접수 상세 '이 문의로 예약 잡기' (프론트 3)
// 문의 → 수동 예약 폼 미리 채우기, 버튼 노출 조건, 서버 오류 문구를 서버 없이 확인합니다.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ApiError } from "../src/lib/api.ts";
import {
  formatVisitRequest,
  mapBookingPrefill,
} from "../src/lib/owner-inquiries/live-mapper.ts";
import { canBookFromInquiry } from "../src/lib/owner-inquiries/rules.ts";
import { scheduleIssue } from "../src/lib/owner-schedule-api.ts";

const detail = (over = {}) => ({
  inquiryId: 31,
  status: "OWNER_CHECK",
  handlerMode: "OWNER",
  safetyFlag: false,
  ownerCheckReason: "AUTO_BOOKING_DISABLED",
  version: 2,
  visitInfo: {
    name: " 김민수 ",
    phone: "010-1234-5678",
    address: "경기 고양시 덕양구 화정로 1",
    addressDetail: "101동 202호",
    lat: 37.63,
    lng: 126.83,
    workCategory: "REPAIR",
  },
  fields: [],
  aiSummary: null,
  photos: [],
  reservation: null,
  createdAt: "2026-12-16T10:00:00+09:00",
  ...over,
});

const message = (messageId, sender, content) => ({
  messageId,
  sender,
  content,
  photoIds: [],
  createdAt: "2026-12-16T10:00:00+09:00",
});

test("문의의 고객 정보와 좌표로 예약 폼을 채우고, 전화번호는 숫자만 남긴다", () => {
  const prefill = mapBookingPrefill(detail(), []);
  assert.deepEqual(prefill, {
    inquiryId: 31,
    closed: false,
    hasReservation: false,
    name: "김민수",
    phone: "01012345678",
    address: "경기 고양시 덕양구 화정로 1",
    addressDetail: "101동 202호",
    location: {
      address: "경기 고양시 덕양구 화정로 1",
      lat: 37.63,
      lng: 126.83,
    },
    workCategory: "REPAIR",
    requestedTime: undefined,
  });
});

test("좌표가 없으면 주소 글자만 채우고 다시 검색하게 둔다", () => {
  const prefill = mapBookingPrefill(
    detail({
      visitInfo: {
        name: null,
        address: "화정동 1",
        workCategory: null,
      },
    }),
    [],
  );
  assert.equal(prefill.address, "화정동 1");
  assert.equal(prefill.location, undefined);
  assert.equal(prefill.phone, undefined);
  assert.equal(prefill.name, undefined);
});

test("고객 희망 시간은 가장 최근 고객 메시지에서 글자로만 꺼낸다", () => {
  const prefill = mapBookingPrefill(detail(), [
    message(1, "CUSTOMER", "방문시간 상담 요청: 2026-12-17 · 오전"),
    message(2, "OWNER", "방문시간 상담 요청: 2026-12-30 · 오후"),
    message(3, "CUSTOMER", "방문시간 상담 요청: 2026-12-18 · 오후"),
    message(4, "CUSTOMER", "감사합니다"),
  ]);
  assert.equal(prefill.requestedTime, "12월 18일 (금) 오후");
});

test("희망 시간 모양이 다르면 받은 글자를 그대로 보여 준다", () => {
  assert.equal(formatVisitRequest(" 2026-12-18 "), "12월 18일 (금)");
  assert.equal(formatVisitRequest("내일 저녁쯤"), "내일 저녁쯤");
});

test("종료된 문의와 살아 있는 예약은 폼에서 막는다", () => {
  assert.equal(
    mapBookingPrefill(detail({ status: "CLOSED" }), []).closed,
    true,
  );
  const reservation = (status) => ({
    reservationId: 5,
    status,
    startAt: "2026-12-18T14:00:00+09:00",
    endAt: "2026-12-18T15:00:00+09:00",
  });
  assert.equal(
    mapBookingPrefill(detail({ reservation: reservation("CONFIRMED") }), [])
      .hasReservation,
    true,
  );
  assert.equal(
    mapBookingPrefill(detail({ reservation: reservation("CANCELED") }), [])
      .hasReservation,
    false,
  );
});

test("예약 잡기 버튼은 사장님이 맡은, 끝나지 않은, 예약 없는 실제 문의에만 보인다", () => {
  const inquiry = (over = {}) => ({
    id: "31",
    businessId: "live",
    status: "OWNER_CHECK",
    closed: false,
    reservation: undefined,
    ...over,
  });
  assert.equal(canBookFromInquiry(inquiry()), true);
  assert.equal(canBookFromInquiry(inquiry({ status: "OWNER_HANDLING" })), true);
  assert.equal(canBookFromInquiry(inquiry({ status: "AI_INTAKE" })), false);
  assert.equal(canBookFromInquiry(inquiry({ closed: true })), false);
  assert.equal(
    canBookFromInquiry(inquiry({ businessId: "biz-hanbit" })),
    false,
  );
  assert.equal(
    canBookFromInquiry(
      inquiry({ reservation: { status: "CONFIRMED", startAt: 0, endAt: 1 } }),
    ),
    false,
  );
  assert.equal(
    canBookFromInquiry(
      inquiry({ reservation: { status: "CANCELED", startAt: 0, endAt: 1 } }),
    ),
    true,
  );
});

test("이미 예약된 문의·종료된 문의 오류는 이유를 따로 알려 준다", () => {
  assert.match(
    scheduleIssue(new ApiError(409, "RESERVATION_ALREADY_EXISTS", "")),
    /이미 예약이 있어요/,
  );
  assert.match(
    scheduleIssue(new ApiError(409, "INQUIRY_CLOSED", "")),
    /종료된 문의/,
  );
  assert.match(
    scheduleIssue(
      new ApiError(400, "INVALID_INPUT", "", [
        { field: "customerPhone", reason: "문의 고객 번호와 다릅니다" },
      ]),
    ),
    /문의한 고객의 휴대전화번호와 달라요/,
  );
  assert.match(
    scheduleIssue(
      new ApiError(400, "INVALID_INPUT", "", [
        { field: "customerPhone", reason: "휴대전화 번호 형식이 아닙니다" },
      ]),
    ),
    /연락처/,
  );
});

// ── 실제 API 호출 (fetch를 가짜로 바꿔 서버 없이 확인) ──
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("폼 채우기용 조회는 상세와 대화만 받고 사진 주소는 받지 않는다", async () => {
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.test";
  const paths = [];
  globalThis.fetch = async (url) => {
    const path = new URL(url).pathname;
    paths.push(path);
    const result = path.endsWith("/messages")
      ? {
          messages: [
            message(
              9,
              "CUSTOMER",
              "방문시간 상담 요청: 2026-12-18 · 시간 무관",
            ),
          ],
          hasMore: false,
        }
      : detail({ photos: [{ photoId: 7, messageId: 9 }] });
    return new Response(
      JSON.stringify({ success: true, code: "OK", message: "", result }),
      { status: 200 },
    );
  };
  const { fetchBookingPrefillLive } =
    await import("../src/lib/owner-inquiries/live-api.ts");
  const loaded = await fetchBookingPrefillLive("token", "31");
  assert.equal(loaded.ok, true);
  assert.equal(loaded.data.requestedTime, "12월 18일 (금) 시간 무관");
  assert.deepEqual(paths.sort(), [
    "/api/v1/owner/inquiries/31",
    "/api/v1/owner/inquiries/31/messages",
  ]);
});
