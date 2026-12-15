import assert from "node:assert/strict";
import { test } from "node:test";
import {
  autoBookingRate,
  loadAiCases,
  loadCurrentRules,
  loadFailedJobs,
  loadIntegrationStatus,
  loadRulesHistory,
  loadUsageStats,
  parseOptionalOwnerId,
  retryNotification,
  changedCorrectionRefs,
  reviewableCorrectionRef,
  saveAiCase,
} from "../src/lib/admin/operations-api.ts";

test("자동예약률은 신규 문의 기준으로 계산하고 0건과 미집계를 구분한다", () => {
  assert.equal(
    autoBookingRate({ inquiries: 3, autoBookedInquiries: 2 }),
    "66.7% (2/3건)",
  );
  assert.equal(
    autoBookingRate({ inquiries: 4, autoBookedInquiries: 0 }),
    "0.0% (0/4건)",
  );
  assert.equal(
    autoBookingRate({ inquiries: 0, autoBookedInquiries: 0 }),
    "신규 문의 없음",
  );
  assert.equal(autoBookingRate({ inquiries: 4 }), "미집계");
  assert.equal(
    autoBookingRate({ inquiries: 1, autoBookedInquiries: 2 }),
    "미집계",
  );
});

test("운영 API는 실제 세션만 쓰고 0건·조회 실패·재발송 실패를 구분한다", async (t) => {
  const oldBase = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "http://localhost:8080";
  t.after(() => {
    if (oldBase === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = oldBase;
  });
  const session = {
    mode: "live",
    token: "adm_example",
    expiresAt: Date.now() + 60_000,
  };
  const requests = [];
  const response = (result) =>
    Response.json({ success: true, code: "OK", message: "", result });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push([url.pathname + url.search, options.method ?? "GET"]);
    assert.equal(options.headers.get("Authorization"), "Bearer adm_example");
    if (url.pathname.endsWith("/retry"))
      return response({
        type: "NOTIFICATION",
        jobId: 21,
        status: "FAILED",
        attemptCount: 4,
      });
    if (url.pathname.endsWith("/usage"))
      return Response.json(
        { success: false, code: "QUERY_FAILED", message: "", result: null },
        { status: 503 },
      );
    if (url.pathname.endsWith("/ai-cases"))
      return Response.json(
        { success: false, code: "NOT_FOUND", message: "", result: null },
        { status: 404 },
      );
    if (url.pathname.endsWith("/ai-cases/17")) {
      assert.equal(options.headers.get("Content-Type"), "application/json");
      assert.deepEqual(JSON.parse(options.body), {
        reviewStatus: "CONFIRMED_ERROR",
        errorCategory: "EXTRACTION",
        priority: "HIGH",
        memo: null,
        reviewedCorrectionRefs: ["12:18"],
      });
      return response({
        decisionId: 17,
        reviewStatus: "CONFIRMED_ERROR",
        review: { errorCategory: "EXTRACTION", priority: "HIGH", memo: null },
      });
    }
    if (url.pathname.endsWith("/rules/current"))
      return response({
        version: "rules-v3",
        commitSha: "a".repeat(40),
        deployedAt: "2026-12-01T09:00:00+09:00",
        files: [{ path: "rules/booking.yaml", content: "version: rules-v3" }],
      });
    if (url.pathname.endsWith("/rules/history"))
      return response({
        content: [
          { commitSha: "b".repeat(40), deployed: false, isCurrent: false },
        ],
        page: 1,
        size: 20,
        totalElements: 21,
        totalPages: 2,
        isLast: true,
      });
    if (url.pathname.endsWith("/status"))
      return response({
        integrations: [
          {
            name: "MAP",
            mode: "FAKE",
            status: "UNKNOWN",
            calls: 0,
            failures: 0,
          },
        ],
      });
    return response({
      type: "AI",
      content: [],
      page: 2,
      size: 20,
      totalElements: 0,
      totalPages: 0,
      isLast: true,
    });
  });
  await assert.rejects(loadFailedJobs({ mode: "mock" }, "AI"), { status: 401 });
  assert.equal(requests.length, 0);
  assert.equal((await loadFailedJobs(session, "AI", 2)).totalElements, 0);
  assert.equal(
    (await loadIntegrationStatus(session)).integrations[0].mode,
    "FAKE",
  );
  await assert.rejects(
    loadUsageStats(session, {
      from: "2026-11-24",
      to: "2026-12-01",
      ownerId: 4,
    }),
    { code: "QUERY_FAILED" },
  );
  assert.equal((await retryNotification(session, 21)).status, "FAILED");
  await assert.rejects(retryNotification(session, -1), RangeError);
  assert.equal((await loadCurrentRules(session)).version, "rules-v3");
  assert.equal((await loadRulesHistory(session, 1)).content[0].deployed, false);
  await assert.rejects(
    loadAiCases(session, {
      caseType: "CORRECTED",
      reviewStatus: "UNREVIEWED",
      ownerId: 4,
    }),
    { status: 404 },
  );
  assert.equal(
    (
      await saveAiCase(session, 17, {
        reviewStatus: "CONFIRMED_ERROR",
        errorCategory: "EXTRACTION",
        priority: "HIGH",
        memo: null,
        reviewedCorrectionRefs: ["12:18"],
      })
    ).reviewStatus,
    "CONFIRMED_ERROR",
  );
  assert.deepEqual(requests, [
    ["/api/v1/admin/failed-jobs?type=AI&page=2", "GET"],
    ["/api/v1/admin/integrations/status", "GET"],
    [
      "/api/v1/admin/stats/usage?from=2026-11-24&to=2026-12-01&ownerId=4",
      "GET",
    ],
    ["/api/v1/admin/failed-jobs/NOTIFICATION/21/retry", "POST"],
    ["/api/v1/admin/rules/current", "GET"],
    ["/api/v1/admin/rules/history?page=1", "GET"],
    [
      "/api/v1/admin/ai-cases?page=0&caseType=CORRECTED&reviewStatus=UNREVIEWED&ownerId=4",
      "GET",
    ],
    ["/api/v1/admin/ai-cases/17", "PATCH"],
  ]);
});

test("0과 잘못된 업체 ID는 필터 비어 있음과 다르고, 확인한 정정값만 저장할 수 있다", () => {
  assert.equal(parseOptionalOwnerId(" "), undefined);
  assert.equal(parseOptionalOwnerId("0"), 0);
  assert.equal(parseOptionalOwnerId("12"), 12);
  assert.ok(Number.isNaN(parseOptionalOwnerId("01e2")));
  const correction = {
    fieldKey: "model",
    aiValue: "MODEL-A",
    correctedValue: "MODEL-B",
    correctedBy: "OWNER",
    confirmedAsAnswer: true,
  };
  const corrections = [
    { ...correction, correctionRef: "12:18" },
    { ...correction, correctionRef: "13:19", confirmedAsAnswer: false },
  ];
  const form = new FormData();
  form.set("reviewedCorrectionRefs", "12:18");
  assert.equal(changedCorrectionRefs(corrections, form), undefined);
  form.append("reviewedCorrectionRefs", "13:19");
  assert.deepEqual(changedCorrectionRefs(corrections, form), [
    "12:18",
    "13:19",
  ]);
  form.delete("reviewedCorrectionRefs");
  assert.deepEqual(changedCorrectionRefs(corrections, form), []);
  assert.equal(reviewableCorrectionRef(correction), null);
  assert.equal(
    reviewableCorrectionRef({ ...correction, correctionRef: "12:18" }),
    "12:18",
  );
  assert.equal(
    reviewableCorrectionRef({
      ...correction,
      fieldKey: "symptom",
      correctionRef: "12:18",
    }),
    null,
  );
  assert.equal(
    reviewableCorrectionRef({
      ...correction,
      correctedValue: null,
      correctionRef: "12:18",
    }),
    null,
  );
});
