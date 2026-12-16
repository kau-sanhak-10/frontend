// 알림함 시간순 + 전체/안전 확인/업무 탭 (사장님 알림함 시간순 변경)
import assert from "node:assert/strict";
import { test } from "node:test";
import { mapNotification } from "../src/lib/owner-work/live-mapper.ts";
import {
  countByFilter,
  notificationRows,
  notificationListHref,
  filterNotifications,
} from "../src/lib/owner-work/rules.ts";

const noti = (id, createdAt, safety = false) => ({
  id,
  businessId: "live",
  event: "NEEDS_CHECK",
  safety,
  refType: "INQUIRY",
  refId: id,
  title: id,
  body: "",
  createdAt,
  readAt: null,
});

const list = [
  noti("old-work", 100),
  noti("new-safety", 400, true),
  noti("new-work", 300),
  noti("old-safety", 200, true),
];

test("전체 탭은 종류를 섞어 최신 것부터 보여 준다", () => {
  assert.deepEqual(
    filterNotifications(list, "ALL").map((n) => n.id),
    ["new-safety", "new-work", "old-safety", "old-work"],
  );
});

test("안전 확인·업무 탭은 그 종류만 최신 것부터 보여 준다", () => {
  assert.deepEqual(
    filterNotifications(list, "SAFETY").map((n) => n.id),
    ["new-safety", "old-safety"],
  );
  assert.deepEqual(
    filterNotifications(list, "WORK").map((n) => n.id),
    ["new-work", "old-work"],
  );
});

test("원래 목록 순서는 바꾸지 않는다", () => {
  filterNotifications(list, "ALL");
  assert.equal(list[0].id, "old-work");
});

test("탭 숫자는 종류별 알림 수다", () => {
  assert.deepEqual(countByFilter(list), { ALL: 4, SAFETY: 2, WORK: 2 });
  assert.deepEqual(countByFilter([]), { ALL: 0, SAFETY: 0, WORK: 0 });
});
test("전체에서 안 읽은 안전 알림은 한 번만 묶고 탭마다 읽음 대상을 구분한다", () => {
  const { priority, rows } = notificationRows(list, "ALL", false);
  assert.deepEqual(
    priority.map((n) => n.id),
    ["new-safety", "old-safety"],
  );
  assert.deepEqual(
    rows.map((n) => n.id),
    ["new-work", "old-work"],
  );
  const mixed = list.map((n) =>
    n.id === "new-safety" ? { ...n, readAt: 500 } : n,
  );
  assert.deepEqual(
    notificationRows(mixed, "ALL", false).rows.map((n) => n.id),
    ["new-safety", "new-work", "old-work"],
  );
  assert.deepEqual(
    notificationRows(mixed, "SAFETY", true).rows.map((n) => n.id),
    ["old-safety"],
  );
  assert.deepEqual(notificationRows(mixed, "WORK", false).unread, rows);
  assert.equal(
    notificationListHref(
      new URLSearchParams("from=notifications&tab=SAFETY&unread=1"),
    ),
    "/owner/notifications?tab=SAFETY&unread=1",
  );
  assert.equal(
    notificationListHref(new URLSearchParams("tab=bogus")),
    "/owner/notifications",
  );
});
test("변경 요청과 변경 확정은 설정을 공유하되 서로 다른 아이콘으로 구분한다", () => {
  const event = (eventType) =>
    mapNotification({
      eventType,
      refType: "RESERVATION",
      refId: 2,
      notificationId: 1,
    });
  assert.equal(event("CHANGE").confirmed, false);
  assert.equal(event("CHANGE_APPLIED").confirmed, true);
  assert.equal(event("RESERVATION_CONFIRMED").confirmed, true);
  assert.equal(event("CHANGE").event, event("CHANGE_APPLIED").event);
});
