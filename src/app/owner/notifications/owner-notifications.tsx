"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { startTransition, useEffect, useRef, useState } from "react";
import { OwnerGate } from "../_components/owner-gate";
import { OwnerTabBar } from "../_components/owner-tab-bar";
import { StatusPanel } from "../_components/status-panel";
import { useNotifications } from "../_components/use-notifications";
import { Chevron, EventIcon } from "../_components/inquiry-icon";
import auth from "../_components/owner-auth.module.css";
import styles from "../_components/owner-inquiries.module.css";
import work from "../_components/owner-work.module.css";
import { DetailSkeleton } from "../inquiries/[id]/detail-states";
import {
  formatDay,
  formatClock,
  formatReceivedAt,
} from "@/lib/owner-inquiries/format";
import { getSessionSnapshot, snapshotToState } from "@/lib/owner-auth/session";
import type { InquirySource } from "@/lib/owner-inquiries/source";
import { NOTIFICATION_PAGE_SIZE } from "@/lib/owner-work/live-api";
import {
  notificationRows,
  notificationListHref,
  NOTIFICATION_FILTER_LABEL,
  notificationHref,
  type NotificationFilter,
} from "@/lib/owner-work/rules";
import { loadVisit, readNotification } from "@/lib/owner-work/source";
import type { OwnerNotification } from "@/lib/owner-work/types";

const EVENT_ICON = {
  NEW_RESERVATION: "add",
  NEEDS_CHECK: "inquiry",
  CHANGE: "change",
  CANCEL: "cancel",
  OTHER: "info",
} as const;

export function OwnerNotifications() {
  return (
    <OwnerGate screenName="알림">
      {({ source }) => (
        <main
          className={`${auth.page} ${styles.withTabBar} ${work.notifications}`}
        >
          <header className={styles.detailHeader}>
            <Link
              href="/owner"
              className={auth.backLink}
              aria-label="홈으로 돌아가기"
            >
              <Chevron back />
            </Link>
            <h1 className={auth.headerTitle}>알림</h1>
            <Link
              href="/owner/notifications/settings"
              className={styles.iconButton}
              aria-label="알림 설정"
            >
              <svg
                aria-hidden="true"
                width="23"
                height="23"
                viewBox="0 0 24 24"
                stroke="currentColor"
                fill="none"
                strokeWidth="1.85"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9.8 2h4.4l.6 2.4 2.2 1.3 2.4-.6 2.2 3.8-1.8 1.8v2.6l1.8 1.8-2.2 3.8-2.4-.6-2.2 1.3-.6 2.4H9.8l-.6-2.4L7 18.3l-2.4.6-2.2-3.8 1.8-1.8v-2.6L2.4 8.9l2.2-3.8 2.4.6 2.2-1.3ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0" />
              </svg>
            </Link>
          </header>
          <NotificationsBody source={source} />
          <OwnerTabBar current="today" />
        </main>
      )}
    </OwnerGate>
  );
}

function NotificationsBody({ source }: { source: InquirySource }) {
  const router = useRouter();
  const { result, loadedAt, reload } = useNotifications(source);
  const params = useSearchParams();
  const selected = params.get("tab");
  const [filter, setFilter] = useState<NotificationFilter>(
    selected === "WORK" || selected === "SAFETY" ? selected : "ALL",
  );
  const [onlyUnread, setOnlyUnread] = useState(params.get("unread") === "1");
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const request = useRef(0);
  useEffect(() => {
    return () => {
      request.current += 1;
    };
  }, [source]);

  function select(tab: NotificationFilter, only = onlyUnread) {
    request.current += 1;
    setOpening(null);
    setOpenError(null);
    setFilter(tab);
    setOnlyUnread(only);
    const query = new URLSearchParams({ tab, unread: only ? "1" : "0" });
    window.history.replaceState(null, "", notificationListHref(query));
    setFailed(false);
  }

  if (result === null) return <DetailSkeleton />;
  if (!result.ok) {
    return (
      <StatusPanel
        tone="error"
        title="알림을 불러오지 못했어요."
        body="확인 필요 문의는 접수함에서 그대로 볼 수 있어요."
      >
        <button
          type="button"
          className={`${auth.button} ${auth.secondary} ${auth.full}`}
          onClick={() => void reload()}
        >
          다시 시도
        </button>
      </StatusPanel>
    );
  }

  const list = result.data.map((n) =>
    readIds.has(n.id) && n.readAt === null ? { ...n, readAt: loadedAt } : n,
  );
  const { unread, priority, rows } = notificationRows(list, filter, onlyUnread);
  const first = priority[0];
  const days = new Map<string, OwnerNotification[]>();
  for (const n of rows) {
    const day = formatDay(n.createdAt, loadedAt);
    const group = days.get(day);
    if (group) group.push(n);
    else days.set(day, [n]);
  }

  function sameSession() {
    if (source.kind === "mock") return true;
    const current = snapshotToState(getSessionSnapshot());
    return (
      current.status === "active" &&
      current.session.accessToken === source.token
    );
  }
  async function open(n: OwnerNotification) {
    if (saving || opening === n.id || !sameSession()) return;
    const id = ++request.current;
    const page = window.location.href;
    // 다른 알림이나 화면을 선택한 뒤에는 이전 요청이 화면을 바꾸지 않게 합니다.
    const current = () =>
      id === request.current && page === window.location.href && sameSession();
    function fail() {
      if (!current()) return;
      request.current += 1;
      setOpening(null);
      setOpenError(n.id);
    }
    setOpening(n.id);
    setOpenError(null);
    const timer = window.setTimeout(fail, 10000);
    try {
      let inquiryId: string | null = null;
      if (n.refType === "RESERVATION") {
        const visit = await loadVisit(source, n.refId);
        if (!current()) return;
        if (!visit.ok || visit.data.id !== n.refId) return fail();
        inquiryId = visit.data.inquiryId;
      }
      if (n.readAt === null) {
        const saved = await readNotification(source, n.id);
        if (!current()) return;
        if (saved.ok) setReadIds((prev) => new Set(prev).add(n.id));
      }
      const origin = new URLSearchParams({
        from: "notifications",
        tab: filter,
      });
      if (onlyUnread) origin.set("unread", "1");
      const href = notificationHref(n, inquiryId);
      startTransition(() => {
        router.push(href + "?" + origin);
        setOpening(null);
      });
    } catch {
      fail();
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function readAll() {
    setSaving(true);
    setFailed(false);
    let partial = false;
    // 서버는 한 건씩만 받으므로 현재 탭의 미확인 알림만 최대 4건씩 보냅니다.
    try {
      for (let i = 0; i < unread.length; i += 4) {
        if (!sameSession()) break;
        const saved = await Promise.all(
          unread.slice(i, i + 4).map((n) => readNotification(source, n.id)),
        );
        const ids = saved.flatMap((r) => (r.ok ? [r.data.id] : []));
        setReadIds((prev) => new Set([...prev, ...ids]));
        if (ids.length !== saved.length) partial = true;
      }
      setFailed(partial);
    } finally {
      setSaving(false);
    }
  }
  if (list.length === 0) {
    return (
      <StatusPanel
        title="새 알림이 없어요."
        body="신규 예약·확인 필요 문의·예약 변경·취소가 생기면 여기에 알려 드려요."
      />
    );
  }

  return (
    <>
      <div className={styles.tabs} role="tablist" aria-label="알림 구분">
        {(Object.keys(NOTIFICATION_FILTER_LABEL) as NotificationFilter[]).map(
          (key) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`noti-tab-${key}`}
              aria-selected={filter === key}
              aria-controls="noti-tabpanel"
              className={styles.tab}
              disabled={saving}
              onClick={() => select(key)}
            >
              {NOTIFICATION_FILTER_LABEL[key]}
            </button>
          ),
        )}
      </div>
      <div
        id="noti-tabpanel"
        role="tabpanel"
        aria-labelledby={`noti-tab-${filter}`}
      >
        <div className={work.filters}>
          <label>
            <input
              type="checkbox"
              checked={onlyUnread}
              disabled={saving}
              onChange={(e) => select(filter, e.target.checked)}
            />
            안 읽음 {unread.length}
          </label>
          <button
            type="button"
            disabled={saving || opening !== null || !unread.length}
            onClick={() => void readAll()}
          >
            {saving ? "읽음 처리 중…" : "모두 읽음"}
          </button>
        </div>
        {failed && (
          <p role="alert" className={auth.hint}>
            일부 알림을 읽음으로 바꾸지 못했어요. 다시 시도해 주세요.
          </p>
        )}
        {first && (
          <button
            type="button"
            className={styles.priority}
            disabled={saving || (priority.length === 1 && opening === first.id)}
            onClick={() =>
              priority.length > 1 ? select("SAFETY", true) : void open(first)
            }
          >
            <EventIcon kind="safety" />
            <span className={styles.cardBody}>
              <strong>
                안전 확인 요청
                {priority.length > 1 ? " " + priority.length + "건" : ""}
              </strong>
              <small>
                {opening === first.id
                  ? "불러오는 중…"
                  : priority.length > 1
                    ? "최근 알림"
                    : "문의 " + first.refId + "번"}{" "}
                · {formatReceivedAt(first.createdAt, loadedAt)}
              </small>
            </span>
            <span>
              {priority.length > 1 ? "모아보기" : "문의 보기"}
              <Chevron />
            </span>
          </button>
        )}
        {first && openError === first.id && (
          <p role="alert" className={auth.hint}>
            상세 내용을 열지 못했어요. 알림을 다시 눌러 주세요.
          </p>
        )}
        {!first && !rows.length && (
          <p className={auth.info}>
            {onlyUnread
              ? "안 읽은 알림이 없어요."
              : filter === "SAFETY"
                ? "안전 확인 요청이 없어요."
                : "업무 알림이 없어요."}
          </p>
        )}
        {Array.from(days, ([day, items]) => (
          <section key={day} className={work.day}>
            <h2>{day}</h2>
            <ul className={`${styles.cardList} ${styles.inquiryRows}`}>
              {items.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    className={work.notiButton}
                    disabled={saving || opening === n.id}
                    data-unread={n.readAt === null}
                    onClick={() => void open(n)}
                  >
                    <EventIcon
                      kind={
                        n.safety
                          ? "safety"
                          : n.confirmed
                            ? "confirmed"
                            : EVENT_ICON[n.event]
                      }
                    />
                    <span className={styles.cardBody}>
                      <strong>
                        {n.safety ? "안전 확인 요청" : n.title}
                        {n.readAt === null && (
                          <>
                            <span
                              className={work.unreadDot}
                              aria-hidden="true"
                            />
                            <span className={styles.srOnly}>안 읽음</span>
                          </>
                        )}
                      </strong>
                      <small>
                        {opening === n.id ? "불러오는 중…" : n.body}
                      </small>
                    </span>
                    <time>{formatClock(n.createdAt)}</time>
                  </button>
                  {openError === n.id && (
                    <p role="alert" className={auth.hint}>
                      상세 내용을 열지 못했어요. 알림을 다시 눌러 주세요.
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {list.length >= NOTIFICATION_PAGE_SIZE && (
          <p className={auth.hint}>최근 {NOTIFICATION_PAGE_SIZE}건만 보여요.</p>
        )}
      </div>
    </>
  );
}
