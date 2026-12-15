import assert from "node:assert/strict";
import { test, afterEach, mock } from "node:test";
import { ApiError } from "../src/lib/api.ts";
import {
  confirmCustomerVerification,
  sendCustomerVerification,
  verificationIssue,
} from "../src/lib/customer-verification.ts";
import {
  actOnCustomerReservation,
  getCustomerReservation,
  searchReservationAddresses,
} from "../src/lib/customer-booking-api.ts";
import { requestCustomerCallback } from "../src/lib/customer-api.ts";
import { readBookingResult } from "../src/lib/customer-booking.ts";

const signal = new AbortController().signal;
const expiration = new Date(Date.now() + 600_000).toISOString();
const inquiry = {
  purpose: "CUSTOMER_VERIFY",
  inquiryId: 10,
  inquiryToken: "inq_test",
};
const lookup = { purpose: "RESERVATION_LOOKUP", linkToken: "x".repeat(43) };
afterEach(() => mock.restoreAll());

function respond(result) {
  mock.restoreAll();
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.test";
  return mock.method(globalThis, "fetch", async () =>
    Response.json({ success: true, code: "OK", message: "", result }),
  );
}
test("고객 인증 대상별 요청 범위와 OTP 응답을 검증한다", async () => {
  const call = respond({
    verificationId: 11,
    expiresAt: expiration,
    resendAvailableAt: expiration,
  });
  await sendCustomerVerification(inquiry, "010-0000-0000", signal);
  await sendCustomerVerification(lookup, "01000000000", signal);
  for (const [index, target] of [inquiry, lookup].entries()) {
    const [url, req] = call.mock.calls[index].arguments;
    assert.equal(url.pathname, "/api/v1/auth/verifications");
    assert.equal(
      req.headers.get("Authorization"),
      index ? null : "Bearer inq_test",
    );
    assert.deepEqual(JSON.parse(req.body), {
      phone: "01000000000",
      purpose: target.purpose,
      ...(index ? { linkToken: lookup.linkToken } : {}),
    });
  }
  await assert.rejects(
    sendCustomerVerification(inquiry, "010bad00000", signal),
  );
  assert.equal(call.mock.callCount(), 2);
  respond({
    purpose: "CUSTOMER_VERIFY",
    inquiryId: 11,
    verifiedAt: expiration,
  });
  await assert.rejects(
    confirmCustomerVerification(inquiry, 11, "000000", signal),
  );
  respond({
    purpose: "INQUIRY_ACCESS",
    accessToken: "cus_mock",
    expiresAt: expiration,
  });
  await assert.rejects(
    confirmCustomerVerification(lookup, 11, "000000", signal),
  );
  respond({
    purpose: "RESERVATION_LOOKUP",
    accessToken: "cus_mock",
    expiresAt: expiration,
  });
  assert.equal(
    (await confirmCustomerVerification(lookup, 11, "000000", signal))
      .accessToken,
    "cus_mock",
  );
});

test("Dev 단축 링크는 허용된 예약 조회에만 쓰고 문자 요청에는 제어값을 보내지 않는다", async () => {
  const call = respond({
    verificationId: 11,
    expiresAt: expiration,
    resendAvailableAt: expiration,
  });
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://dev-api.illo.ai.kr";
  const short = { ...lookup, linkToken: "dev-test-qa" };
  const allowed = { ...short, allowDevLink: true };
  const send = (target) =>
    sendCustomerVerification(target, "01000000000", signal);
  await assert.rejects(send(short), /업체 접수 링크/);
  await assert.rejects(
    send({ ...allowed, purpose: "INQUIRY_ACCESS" }),
    /업체 접수 링크/,
  );
  await send(allowed);
  assert.equal(call.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(call.mock.calls[0].arguments[1].body), {
    ...short,
    phone: "01000000000",
  });
});

test("알림 미발송·번호 불일치·시도 제한과 예약 저장 상태를 각각 처리한다", async () => {
  const code = (value, result) => new ApiError(400, value, "", result);
  assert.match(
    verificationIssue(code("VERIFICATION_CODE_MISMATCH", { attemptsLeft: 4 }))
      .message,
    /4회/,
  );
  assert.equal(verificationIssue(code("VERIFICATION_EXPIRED")).clear, true);
  assert.equal(
    verificationIssue(code("VERIFICATION_ATTEMPTS_EXCEEDED")).clear,
    true,
  );
  assert.equal(
    verificationIssue(
      code("VERIFICATION_SEND_LIMITED", { retryAfterSeconds: 15 }),
    ).wait,
    15000,
  );
  assert.match(
    verificationIssue(code("VERIFICATION_SEND_FAILED")).message,
    /문자를 보내지/,
  );
  const canceled = {
    reservationId: 10,
    status: "CANCELED",
    startAt: "2026-11-23T10:00:00+09:00",
    endAt: "2026-11-23T11:00:00+09:00",
    version: 2,
    address: "가상 주소",
  };
  assert.equal(
    readBookingResult({ ...canceled, notifications: [] }, true).status,
    "CANCELED",
  );
  const call = respond(canceled);
  assert.equal(
    (await getCustomerReservation(10, "cus_mock", signal)).status,
    "CANCELED",
  );
  await assert.rejects(getCustomerReservation(11, "cus_mock", signal));
  await assert.rejects(getCustomerReservation(10, "own_mock", signal));
  assert.equal(call.mock.callCount(), 2);
});

test("변경 요청은 희망 정보만 전송하고, 제안 수락·취소는 서버 재조회 결과로 보여 준다", async () => {
  const original = {
    reservationId: 10,
    status: "CONFIRMED",
    startAt: "2026-12-03T10:00:00+09:00",
    endAt: "2026-12-03T11:00:00+09:00",
    version: 1,
    address: "가상 주소",
    activeChange: null,
  };
  const proposed = {
    ...original,
    activeChange: {
      changeId: 12,
      status: "PROPOSED",
      proposed: {
        startAt: "2026-12-03T14:00:00+09:00",
        endAt: "2026-12-03T15:00:00+09:00",
        address: null,
      },
      expiresAt: expiration,
    },
  };
  const call = respond(proposed);
  const request = await actOnCustomerReservation(
    original,
    "cus_mock",
    { type: "request", note: "오후로 변경" },
    signal,
  );
  assert.equal(request.startAt, original.startAt);
  assert.equal(
    request.activeChange.proposed.startAt,
    proposed.activeChange.proposed.startAt,
  );
  const [first, ownRead] = call.mock.calls.map((v) => v.arguments);
  assert.equal(
    first[0].pathname,
    "/api/v1/customer/reservations/10/change-requests",
  );
  assert.deepEqual(JSON.parse(first[1].body), {
    requestNote: "오후로 변경",
    baseVersion: 1,
  });
  assert.equal(ownRead[0].pathname, "/api/v1/customer/reservations/10");
  assert.equal(ownRead[1].headers.get("Authorization"), "Bearer cus_mock");

  const changed = {
    ...original,
    ...proposed.activeChange.proposed,
    address: original.address,
    version: 2,
  };
  const acceptCall = respond(changed);
  const applied = await actOnCustomerReservation(
    original,
    "cus_mock",
    { type: "accept", changeId: 12 },
    signal,
  );
  assert.equal(applied.version, 2);
  assert.equal(applied.startAt, proposed.activeChange.proposed.startAt);
  assert.equal(
    acceptCall.mock.calls[0].arguments[0].pathname,
    "/api/v1/customer/reservations/10/changes/12/accept",
  );
  assert.deepEqual(JSON.parse(acceptCall.mock.calls[0].arguments[1].body), {
    baseVersion: 1,
  });
  const rejectedCall = respond(original);
  const kept = await actOnCustomerReservation(
    original,
    "cus_mock",
    { type: "reject", changeId: 12 },
    signal,
  );
  assert.equal(kept.startAt, original.startAt);
  assert.equal(rejectedCall.mock.calls[0].arguments[1].body, undefined);
  const cancelCall = respond({ ...changed, status: "CANCELED", version: 3 });
  const canceled = await actOnCustomerReservation(
    changed,
    "cus_mock",
    { type: "cancel" },
    signal,
  );
  assert.equal(canceled.status, "CANCELED");
  assert.deepEqual(JSON.parse(cancelCall.mock.calls[0].arguments[1].body), {
    version: 2,
  });
});

test("주소 검색과 전화 회신은 각각 인증된 예약·문의에만 요청한다", async () => {
  const location = { address: "테스트 주소", lat: 37.6, lng: 126.8 };
  const search = respond({ addresses: [location] });
  assert.deepEqual(
    await searchReservationAddresses(10, "cus_mock", "테스트", signal),
    [location],
  );
  assert.equal(
    search.mock.calls[0].arguments[0].pathname,
    "/api/v1/customer/reservations/10/addresses",
  );
  await assert.rejects(
    searchReservationAddresses(10, "own_mock", "테스트", signal),
  );
  assert.equal(search.mock.callCount(), 1);
  const callback = respond({ requestType: "CALLBACK", status: "WAITING" });
  await requestCustomerCallback(
    5,
    "inq_test",
    "테스트",
    "010-0000-0000",
    signal,
  );
  const [target, req] = callback.mock.calls[0].arguments;
  assert.equal(
    target.pathname,
    "/api/v1/customer/inquiries/5/callback-requests",
  );
  assert.deepEqual(JSON.parse(req.body), {
    name: "테스트",
    phone: "01000000000",
  });
});
