"use client";

// 업무 알림 확인 (B-26)
// - 알림은 종류를 섞어 최신 것부터 보여 주고, 위 탭으로 안전 확인 요청·업무 알림만 골라 볼 수 있습니다.
// - 안 읽은 안전 확인 요청이 있으면 어느 탭에서든 맨 위에 알려 줍니다.
// - 보고 있는 동안 30초마다, 다른 탭에서 돌아오면 바로 새 알림을 불러옵니다.
// - 알림을 누르면 읽음으로 바꾸고 해당 문의·예약 상세로 이동합니다.
// - 읽음은 업무 처리 완료가 아닙니다. 문의·예약 상태는 바뀌지 않습니다.
// - 예시 로그인은 목업, 실제 로그인은 서버 알림(BE-14)을 보여 줍니다. (FE-16)
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { OwnerGate } from "../_components/owner-gate";
import { OwnerTabBar } from "../_components/owner-tab-bar";
import { StatusPanel } from "../_components/status-panel";
import { useLoad } from "../_components/use-load";
import auth from "../_components/owner-auth.module.css";
import styles from "../_components/owner-inquiries.module.css";
import work from "../_components/owner-work.module.css";
import { DetailSkeleton } from "../inquiries/[id]/detail-states";
import { formatReceivedAt } from "@/lib/owner-inquiries/format";
import { getSessionSnapshot } from "@/lib/owner-auth/session";
import type { InquirySource } from "@/lib/owner-inquiries/source";
import { NOTIFICATION_PAGE_SIZE } from "@/lib/owner-work/live-api";
import {
  countByFilter,
  filterNotifications,
  NOTIFICATION_FILTER_LABEL,
  notificationHref,
  unreadCount,
  type NotificationFilter,
} from "@/lib/owner-work/rules";
import { loadNotifications, readNotification } from "@/lib/owner-work/source";
import type { OwnerNotification } from "@/lib/owner-work/types";

/** 알림함을 보고 있는 동안 새 알림을 확인하는 간격 */
const REFRESH_MS = 30_000;

export function OwnerNotifications() {
  return (
    <OwnerGate screenName="알림">
      {({ source }) => (
        <main className={`${auth.page} ${styles.withTabBar}`}>
          <header className={styles.detailHeader}>
            <Link
              href="/owner"
              className={auth.backLink}
              aria-label="홈으로 돌아가기"
            >
              ‹
            </Link>
            <h1 className={auth.headerTitle}>알림</h1>
            <Link
              href="/owner/notifications/settings"
              className={styles.headerAction}
            >
              설정
            </Link>
          </header>
          <NotificationsBody source={source} />
          <OwnerTabBar />
        </main>
      )}
    </OwnerGate>
  );
}

function NotificationsBody({ source }: { source: InquirySource }) {
  const router = useRouter();
  const fetcher = useCallback(() => loadNotifications(source), [source]);
  const { result, loadedAt, reload, refresh } = useLoad(fetcher);
  // 이 화면에서 읽음 처리한 알림 (다시 불러오기 전까지 화면에 반영)
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState<NotificationFilter>("ALL");

  // 화면이 보일 때만 30초마다 새로 불러오고, 다른 탭·앱에서 돌아오면 바로 불러옵니다.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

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
  const counts = countByFilter(list);
  const visible = filterNotifications(list, filter);
  const unreadSafety = list.filter((n) => n.safety && n.readAt === null).length;
  // 업무 탭에서는 늘, 전체 탭에서는 안 읽은 안전 확인 요청이 위 3건 밖으로 밀렸을 때만 알려 줍니다.
  const showSafetyBanner =
    unreadSafety > 0 &&
    (filter === "WORK" ||
      (filter === "ALL" &&
        visible.some(
          (n, index) => n.safety && n.readAt === null && index >= 3,
        )));

  async function open(n: OwnerNotification) {
    if (n.readAt === null) {
      setReadIds((prev) => new Set(prev).add(n.id));
      // 읽음 저장에 실패해도 이동은 막지 않습니다. 다음에 다시 열면 안 읽음으로 보여요.
      await readNotification(source, n.id);
      if (source.kind === "live" && !getSessionSnapshot()) return;
    }
    router.push(notificationHref(n));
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
              onClick={() => setFilter(key)}
            >
              {NOTIFICATION_FILTER_LABEL[key]} {counts[key]}
            </button>
          ),
        )}
      </div>
      <div
        id="noti-tabpanel"
        role="tabpanel"
        aria-labelledby={`noti-tab-${filter}`}
        className={styles.groups}
      >
        <p className={auth.hint}>안 읽은 알림 {unreadCount(list)}건</p>
        {showSafetyBanner ? (
          <button
            type="button"
            className={`${work.notiButton} ${work.notiSafety}`}
            onClick={() => setFilter("SAFETY")}
          >
            <span className={styles.cardTitle}>
              안 읽은 안전 확인 요청이 {unreadSafety}건 있어요
            </span>
            <span className={styles.cardNote}>눌러서 먼저 확인해 주세요.</span>
          </button>
        ) : null}
        {visible.length === 0 ? (
          <p className={auth.info}>
            {filter === "SAFETY"
              ? "안전 확인 요청이 없어요."
              : "업무 알림이 없어요."}
          </p>
        ) : (
          <NotificationList items={visible} now={loadedAt} onOpen={open} />
        )}
        {list.length >= NOTIFICATION_PAGE_SIZE ? (
          <p className={auth.hint}>최근 {NOTIFICATION_PAGE_SIZE}건만 보여요.</p>
        ) : null}
      </div>
    </>
  );
}

function NotificationList({
  items,
  now,
  onOpen,
}: {
  items: OwnerNotification[];
  now: number;
  onOpen: (n: OwnerNotification) => void;
}) {
  return (
    <ul className={styles.cardList}>
      {items.map((n) => (
        <li key={n.id}>
          <button
            type="button"
            className={`${work.notiButton} ${n.safety ? work.notiSafety : n.readAt === null ? work.notiUnread : ""}`}
            onClick={() => void onOpen(n)}
          >
            <span className={styles.cardTop}>
              <span className={styles.cardTitle}>
                {n.readAt === null ? (
                  <>
                    <span className={work.unreadDot} aria-hidden="true" />{" "}
                    <span className={styles.srOnly}>안 읽음 · </span>
                  </>
                ) : null}
                {n.safety ? (
                  <span className={work.safetyTag}>안전 확인</span>
                ) : null}
                {n.title}
              </span>
            </span>
            {n.body && n.body !== n.title && (
              <span className={styles.cardNote}>{n.body}</span>
            )}
            <span className={styles.cardTime}>
              {formatReceivedAt(n.createdAt, now)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
