import assert from "node:assert/strict";
import { test } from "node:test";
import {
  loadFailedJobs,
  loadIntegrationStatus,
  loadUsageStats,
  retryNotification,
} from "../src/lib/admin/operations-api.ts";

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
  assert.deepEqual(requests, [
    ["/api/v1/admin/failed-jobs?type=AI&page=2", "GET"],
    ["/api/v1/admin/integrations/status", "GET"],
    [
      "/api/v1/admin/stats/usage?from=2026-11-24&to=2026-12-01&ownerId=4",
      "GET",
    ],
    ["/api/v1/admin/failed-jobs/NOTIFICATION/21/retry", "POST"],
  ]);
});
