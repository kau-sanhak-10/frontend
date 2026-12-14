// 개인정보 삭제·고객정보 접근 기록 (FE-21 · O-09)
// 서버 없이, 백엔드 BE-19 DTO와 같은 모양의 예시 응답과 목업으로 검사합니다.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import {
  accessLogQuery,
  targetError,
  TARGET_LABEL,
  TARGET_OPTIONS,
  deletePrivacyLive,
  deletePrivacyMock,
  deleteReasonText,
  fetchAccessLogsLive,
  fetchAccessLogsMock,
  mockPrivacyConfig,
  parseInquiryIds,
  rangeError,
  referenceError,
} from "../src/lib/admin/privacy.ts";

const realFetch = globalThis.fetch;
const previousBase = process.env.NEXT_PUBLIC_API_BASE_URL;
let calls = [];

function reply(status, body) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
}

beforeEach(() => {
  calls = [];
  mockPrivacyConfig.delayMs = 0;
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.test";
});
afterEach(() => {
  globalThis.fetch = realFetch;
  if (previousBase === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
  else process.env.NEXT_PUBLIC_API_BASE_URL = previousBase;
});

test("문의 번호: 쉼표·띄어쓰기로 나누고 중복을 뺀다", () => {
  assert.deepEqual(parseInquiryIds("101, 102 101\n103"), {
    ok: true,
    ids: ["101", "102", "103"],
  });
});

test("문의 번호: 비었거나 숫자가 아니거나 50건을 넘으면 막는다", () => {
  assert.equal(parseInquiryIds("  ").ok, false);
  assert.match(parseInquiryIds("101, 김고객").error, /문의 번호가 아니에요/);
  assert.equal(parseInquiryIds("0").ok, false);
  const many = Array.from({ length: 51 }, (_, i) => i + 1).join(",");
  assert.match(parseInquiryIds(many).error, /50건/);
});

test("접근 기록: 번호만 조회하거나 18자리를 넘으면 전송하지 않는다", async () => {
  assert.ok(targetError({ targetId: "1" }));
  assert.equal(
    targetError({ targetType: "photo", targetId: " 123456789012345678 " }),
    null,
  );
  for (const targetId of ["01", "0", "1234567890123456789"]) {
    const result = await fetchAccessLogsLive("test", {
      targetType: "inquiry",
      targetId,
    });
    assert.equal(result.code, "INVALID");
  }
  assert.equal(calls.length, 0);
  for (const target of [
    "inquiry.messages",
    "photo",
    "handoff_request",
    "owner.home",
    "reservation",
    "inquiry.status",
    "inquiry.handler",
    "inquiry.list",
    "access_log",
    "access_log.inquiry.messages",
  ]) {
    assert.ok(
      TARGET_OPTIONS.some(
        (o) =>
          o.value === target && o.label === TARGET_LABEL[target.toUpperCase()],
      ),
    );
  }
});

test("삭제할 문의 번호가 다른 숫자로 반올림될 때 요청을 보내지 않는다", async () => {
  const id = "9007199254740993";
  assert.equal(parseInquiryIds(id).ok, false);
  assert.equal(
    (
      await deletePrivacyLive("test", {
        inquiryIds: [id],
        basis: "CUSTOMER_REQUEST",
      })
    ).code,
    "INVALID",
  );
  assert.equal(calls.length, 0);
});

test("참조 값: 영문·숫자·-·_만, 이름·전화번호 같은 값은 막는다", () => {
  assert.equal(referenceError(""), null);
  assert.equal(referenceError("REQ-2026_01"), null);
  assert.notEqual(referenceError("김고객"), null);
  assert.notEqual(referenceError("010 1234 5678"), null);
});

test("조회 기간: 둘 다 비우거나, 시작≤끝이고 31일 이내", () => {
  assert.equal(rangeError(), null);
  assert.notEqual(rangeError("2026-12-01"), null);
  assert.notEqual(rangeError("2026-12-07", "2026-12-01"), null);
  assert.equal(rangeError("2026-11-07", "2026-12-07"), null); // 31일
  assert.match(rangeError("2026-11-06", "2026-12-07"), /31일/);
});

test("삭제 요청: 숫자 번호·근거·참조 값을 보내고 결과를 나눠 받는다", async () => {
  reply(200, {
    success: true,
    code: "COMMON200",
    message: "ok",
    result: {
      deleted: [
        {
          inquiryId: 101,
          messages: 6,
          photos: 2,
          fields: 5,
          customerDeleted: false,
          kept: ["RESERVATION_RECORD"],
        },
      ],
      failed: [{ inquiryId: 102, reason: "PHOTO_DELETE_FAILED" }],
    },
  });
  const res = await deletePrivacyLive("adm_t", {
    inquiryIds: ["101", "102"],
    basis: "CUSTOMER_REQUEST",
    reference: "REQ-1",
  });
  assert.equal(calls[0].url.endsWith("/api/v1/admin/privacy/deletions"), true);
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    inquiryIds: [101, 102],
    basis: "CUSTOMER_REQUEST",
    reference: "REQ-1",
  });
  assert.equal(calls[0].init.headers.get("Authorization"), "Bearer adm_t");
  assert.equal(res.ok, true);
  assert.deepEqual(res.data.deleted[0].kept, ["RESERVATION_RECORD"]);
  assert.equal(res.data.failed[0].inquiryId, "102");
});

test("삭제 요청: 참조 값이 없으면 보내지 않는다", async () => {
  reply(200, {
    success: true,
    code: "OK",
    message: "",
    result: { deleted: [], failed: [] },
  });
  await deletePrivacyLive("adm_t", {
    inquiryIds: ["5"],
    basis: "CUSTOMER_REQUEST",
  });
  assert.equal("reference" in JSON.parse(calls[0].init.body), false);
});

test("삭제 422: 하나라도 막히면 문의별 이유를 돌려주고 아무것도 지우지 않았다고 알린다", async () => {
  reply(422, {
    success: false,
    code: "PRIVACY_DELETE_NOT_ALLOWED",
    message: "지금은 지울 수 없는 문의가 있습니다",
    result: { reasons: [{ inquiryId: 109, reason: "ACTIVE_RESERVATION" }] },
  });
  const res = await deletePrivacyLive("adm_t", {
    inquiryIds: ["101", "109"],
    basis: "CUSTOMER_REQUEST",
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, "DELETE_NOT_ALLOWED");
  assert.deepEqual(res.reasons, [
    { inquiryId: "109", reason: "ACTIVE_RESERVATION" },
  ]);
  assert.match(deleteReasonText("ACTIVE_RESERVATION"), /예약/);
  assert.match(deleteReasonText("UNKNOWN_X"), /UNKNOWN_X/);
});

test("최고 운영자가 아니면(ADMIN_ROLE_REQUIRED) 권한 오류로 구분한다", async () => {
  reply(403, {
    success: false,
    code: "ADMIN_ROLE_REQUIRED",
    message: "",
    result: null,
  });
  const res = await deletePrivacyLive("adm_t", {
    inquiryIds: ["1"],
    basis: "CUSTOMER_REQUEST",
  });
  assert.equal(res.code, "ROLE_REQUIRED");
});

test("접근 기록: 조건을 쿼리로 보내고 대문자 대상·숫자 ID를 화면 모양으로 바꾼다", async () => {
  reply(200, {
    success: true,
    code: "OK",
    message: "",
    result: {
      content: [
        {
          at: "2026-12-07T10:00:00+09:00",
          actorType: "OWNER",
          actorId: 12,
          action: "VIEW",
          targetType: "INQUIRY.FIELDS",
          targetId: 101,
          result: "SUCCESS",
        },
      ],
      page: 0,
      size: 50,
      totalElements: 1,
      totalPages: 1,
      isLast: true,
      truncated: true,
    },
  });
  const res = await fetchAccessLogsLive("adm_t", {
    from: "2026-12-01",
    to: "2026-12-07",
    targetType: "inquiry",
    targetId: " 101 ",
  });
  const url = new URL(calls[0].url, "http://x");
  assert.equal(url.pathname, "/api/v1/admin/access-logs");
  assert.equal(url.searchParams.get("targetId"), "101");
  assert.equal(url.searchParams.get("targetType"), "inquiry");
  assert.equal(url.searchParams.get("from"), "2026-12-01");
  assert.equal(res.data.items[0].targetId, "101");
  assert.equal(res.data.items[0].at, Date.parse("2026-12-07T10:00:00+09:00"));
  assert.equal(res.data.truncated, true);
});

test("접근 기록 502: 0건이 아니라 '불러오지 못함'으로 구분한다", async () => {
  reply(502, {
    success: false,
    code: "ACCESS_LOG_QUERY_FAILED",
    message: "",
    result: null,
  });
  const res = await fetchAccessLogsLive("adm_t", {});
  assert.equal(res.ok, false);
  assert.equal(res.code, "LOG_UNAVAILABLE");
});

test("접근 기록 쿼리: 비운 조건은 보내지 않는다", () => {
  assert.equal(accessLogQuery({}), "/api/v1/admin/access-logs?page=0&size=50");
});

test("목업: 직원 운영자는 막히고, 진행 중 예약이 하나라도 있으면 아무것도 지우지 않는다", async () => {
  assert.equal(
    (
      await deletePrivacyMock("STAFF", {
        inquiryIds: ["101"],
        basis: "CUSTOMER_REQUEST",
      })
    ).code,
    "ROLE_REQUIRED",
  );
  assert.equal((await fetchAccessLogsMock("STAFF", {})).code, "ROLE_REQUIRED");
  const blocked = await deletePrivacyMock("SUPER", {
    inquiryIds: ["101", "109"],
    basis: "CUSTOMER_REQUEST",
  });
  assert.equal(blocked.code, "DELETE_NOT_ALLOWED");
  assert.equal(blocked.reasons.length, 1);
  const partial = await deletePrivacyMock("SUPER", {
    inquiryIds: ["101", "107"],
    basis: "CUSTOMER_REQUEST",
  });
  assert.equal(partial.data.deleted.length, 1);
  assert.equal(partial.data.failed[0].reason, "PHOTO_DELETE_FAILED");
  const retention = await deletePrivacyMock("SUPER", {
    inquiryIds: ["101"],
    basis: "RETENTION_EXPIRED",
  });
  assert.equal(retention.reasons[0].reason, "RETENTION_PERIOD_UNDEFINED");
});
