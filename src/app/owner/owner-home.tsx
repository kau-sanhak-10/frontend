"use client";

import Image from "next/image";
import Link from "next/link";
import { Chevron, InquiryIcon } from "./_components/inquiry-icon";
import { useCallback, useState, useRef } from "react";
import { OwnerGate } from "./_components/owner-gate";
import { OwnerTabBar } from "./_components/owner-tab-bar";
import { StatusPanel } from "./_components/status-panel";
import { useLoad } from "./_components/use-load";
import auth from "./_components/owner-auth.module.css";
import styles from "./_components/owner-inquiries.module.css";
import { loadOverview, type InquirySource } from "@/lib/owner-inquiries/source";
import {
  groupOf,
  isSafety,
  splitSafety,
  filterByTab,
} from "@/lib/owner-inquiries/rules";
import {
  areaOf,
  formatClock,
  formatReceivedAt,
  formatMonthDay,
  formatTodayHeader,
} from "@/lib/owner-inquiries/format";
import type { InquirySummary, HomeVisit } from "@/lib/owner-inquiries/types";

/** 사장님 홈 (피그마 B01) */
export function OwnerHome() {
  return (
    <OwnerGate screenName="홈">
      {({ source, session }) => (
        <OwnerHomeBody source={source} businessName={session.businessName} />
      )}
    </OwnerGate>
  );
}

function OwnerHomeBody({
  source,
  businessName,
}: {
  source: InquirySource;
  businessName: string;
}) {
  const fetcher = useCallback(() => loadOverview(source), [source]);
  const { result, loadedAt, reload } = useLoad(fetcher);

  return (
    <main className={`${auth.page} ${styles.withTabBar} ${styles.homePage}`}>
      <header className={styles.appBar}>
        <Image
          src="/owner/common/ilro-wordmark.svg"
          width={50}
          height={32}
          alt="일로"
          priority
        />

        <Link
          href="/owner/notifications"
          className={styles.iconButton}
          aria-label="알림"
        >
          <Image src="/owner/common/bell.svg" width={22} height={22} alt="" />
        </Link>
      </header>

      <div className={styles.bizRow}>
        <h1 className={styles.bizName}>{businessName}</h1>
        {loadedAt > 0 && (
          <p className={styles.bizDate}>{formatTodayHeader(loadedAt)}</p>
        )}
      </div>
      {result === null ? (
        <HomeSkeleton />
      ) : !result.ok ? (
        <StatusPanel
          tone="error"
          title="오늘 현황을 불러오지 못했어요."
          body={
            "예약이 0건인 것이 아니에요.\n연결 상태를 확인한 뒤 다시 불러와 주세요."
          }
        >
          <button
            type="button"
            className={`${auth.button} ${auth.secondary} ${auth.full}`}
            onClick={() => void reload()}
          >
            다시 불러오기
          </button>
        </StatusPanel>
      ) : (
        <HomeContent
          inquiries={result.data.inquiries}
          visits={result.data.visits}
          now={loadedAt}
        />
      )}

      <OwnerTabBar current="today" />
    </main>
  );
}

function HomeContent({
  inquiries,
  visits,
  now,
}: {
  inquiries: InquirySummary[];
  visits: HomeVisit[];
  now: number;
}) {
  // 홈 건수와 접수함 '확인 필요' 탭 건수는 같은 함수로 셉니다.
  const checks = filterByTab(inquiries, "OWNER_CHECK");
  const pending = visits.filter(
    (v) => v.reservation.status !== "COMPLETED" && v.reservation.endAt > now,
  );
  const remaining = pending.length;
  const intakeCount = inquiries.filter(
    (i) => groupOf(i) === "AI_INTAKE",
  ).length;

  // 다음에 갈 방문(아직 끝나지 않은 첫 방문)을 주황색 점으로 표시합니다.
  const nextVisitId = pending[0]?.id;
  const empty =
    !checks.length &&
    !visits.length &&
    !intakeCount &&
    !inquiries.some((i) => groupOf(i) === "OWNER_HANDLING");

  return (
    <>
      {empty && (
        <StatusPanel
          icon={
            <Image
              src="/owner/schedule/calendar-active.svg"
              width={32}
              height={32}
              alt=""
            />
          }
          title="오늘은 확인할 일도, 방문도 없어요."
          body={
            "새 문의나 예약이 들어오면 여기에 바로 보여드려요.\n전화로 받은 예약은 직접 추가할 수 있어요."
          }
        >
          <Link
            href="/owner/schedule?add=visit"
            className={`${auth.button} ${auth.secondary} ${auth.full}`}
          >
            예약 직접 추가
          </Link>
          <Link href="/owner/visits" className={styles.homeSectionLink}>
            방문 작업 보기
          </Link>
        </StatusPanel>
      )}
      {!empty && (
        <>
          <section className={styles.homeSection} aria-labelledby="home-checks">
            <div className={styles.checkHeader}>
              <h2 id="home-checks">
                확인할 일 <span>{checks.length}건</span>
              </h2>
              <Link href="/owner/inquiries">
                전체 보기 <Chevron />
              </Link>
            </div>
            {checks.length === 0 ? (
              <p className={auth.info}>
                지금 확인할 일은 없어요. 새 문의는 덕구가 먼저 접수해요.
              </p>
            ) : (
              <CheckCards checks={checks} now={now} />
            )}
          </section>

          <section className={styles.homeSection} aria-labelledby="home-visits">
            <div className={styles.homeSectionHeader}>
              <h2 id="home-visits" className={styles.homeSectionTitle}>
                오늘 방문
              </h2>
              {/* 방문 작업(메모·완료)은 일정 탭과 별도 화면이라 여기서 들어갑니다. (FE-13) */}
              <Link href="/owner/visits" className={styles.homeSectionCount}>
                {visits.length === 0
                  ? "방문 작업 보기"
                  : remaining === 0
                    ? "오늘 방문 끝"
                    : `남은 ${remaining}곳`}
              </Link>
            </div>
            {visits.length === 0 ? (
              <p className={auth.info}>오늘 잡힌 방문은 없어요.</p>
            ) : (
              <ol className={styles.timeline}>
                {visits.map((visit) => {
                  const reservation = visit.reservation;
                  const area = areaOf(reservation.address);
                  const place = reservation.address.slice(area.length).trim();
                  return (
                    <li key={visit.id}>
                      <Link
                        href={
                          reservation.id != null
                            ? `/owner/visits/${reservation.id}`
                            : `/owner/inquiries/${visit.id}`
                        }
                        className={styles.timelineItem}
                      >
                        <span className={styles.timelineTime}>
                          <strong>{formatClock(reservation.startAt)}</strong>
                          <span>–{formatClock(reservation.endAt)}</span>
                        </span>
                        <span
                          className={`${styles.timelineAxis} ${
                            visit.id === nextVisitId ? styles.timelineNext : ""
                          }`}
                          aria-hidden="true"
                        />
                        <span className={styles.timelineBody}>
                          <span className={styles.timelineTop}>
                            <span className={styles.timelineArea}>{area}</span>
                            {reservation.status === "COMPLETED" ? (
                              <span className={styles.cardNote}>작업 완료</span>
                            ) : reservation.status === "REQUESTED" ? (
                              <span className={styles.timelineChange}>
                                예약 요청
                              </span>
                            ) : reservation.changeRequest ? (
                              <span className={styles.timelineChange}>
                                변경 요청 · 예약 유지
                              </span>
                            ) : (
                              <span className={styles.statusConfirmed}>
                                <Image
                                  src="/owner/common/status-check.svg"
                                  width={14}
                                  height={14}
                                  alt=""
                                />
                                예약 확정
                              </span>
                            )}
                          </span>
                          {place && (
                            <span className={styles.timelinePlace}>
                              {place}
                            </span>
                          )}
                          <span className={styles.timelineNote}>
                            {visit.customerLabel} · {visit.title}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {/* 덕구와 대화 중인 문의가 있을 때만 보여 줍니다. 0건 안내는 위 카드와 헷갈려요. */}
          {intakeCount > 0 && (
            <Link href="/owner/inquiries" className={styles.intakeCard}>
              <Image
                src="/owner/common/deokgu-intake.png"
                width={44}
                height={48}
                alt=""
              />
              <span className={styles.intakeText}>
                <span className={styles.intakeTitle}>덕구가 접수 중</span>
                <span className={styles.intakeNote}>
                  {intakeCount}건 · 사진·증상 확인 중
                </span>
              </span>
              <Image
                src="/owner/common/next-18.svg"
                width={18}
                height={18}
                alt=""
              />
            </Link>
          )}
        </>
      )}
    </>
  );
}

function CheckCards({
  checks,
  now,
}: {
  checks: InquirySummary[];
  now: number;
}) {
  const { safety, regular } = splitSafety(checks);
  const cards = safety.length ? [safety[0], ...regular] : regular;
  const [selected, setSelected] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const index = Math.min(selected, cards.length - 1);
  const inquiry = cards[index];
  const reason = inquiry.ownerCheckReason;
  const change = inquiry.reservation?.changeRequest;
  const safe = isSafety(inquiry);
  const many = safe && safety.length > 1;
  const schedule = !safe && reason === "SCHEDULE_CHANGE";
  const mascot =
    !safe && (reason === "AI_HANDOFF" || reason === "REQUIRED_INFO_MISSING");
  const title = safe
    ? "안전 확인 요청" + (many ? " " + safety.length + "건" : "")
    : schedule
      ? "방문 시간 변경 요청"
      : inquiry.title;
  const note = safe
    ? many
      ? "“" + inquiry.title + "” 외 " + (safety.length - 1) + "건"
      : inquiry.title
    : schedule && change && inquiry.reservation
      ? `${formatMonthDay(inquiry.reservation.startAt)} ${formatClock(inquiry.reservation.startAt)} → ${change.requestedLabel}`
      : reason === "AI_HANDOFF"
        ? "덕구가 확인을 요청했어요."
        : reason === "CUSTOMER_REQUEST"
          ? "직접 상담을 요청했어요."
          : inquiry.note;
  const by = many
    ? "최근 접수"
    : safe
      ? "문의 " + inquiry.id + "번"
      : inquiry.customerLabel === "고객"
        ? ""
        : inquiry.customerLabel + "님";
  const move = (delta: number) =>
    setSelected(Math.max(0, Math.min(index + delta, cards.length - 1)));
  return (
    <>
      <Link
        key={inquiry.id}
        className={styles.checkCard}
        href={
          many
            ? "/owner/inquiries?safety=check&from=home"
            : `/owner/inquiries/${inquiry.id}?from=home`
        }
        onTouchStart={(event) => {
          const touch = event.touches[0];
          start.current =
            event.touches.length === 1
              ? { x: touch.clientX, y: touch.clientY }
              : null;
        }}
        onTouchEnd={(event) => {
          if (start.current === null) return;
          const touch = event.changedTouches[0];
          const distance = start.current.x - touch.clientX;
          const vertical = Math.abs(start.current.y - touch.clientY);
          start.current = null;
          if (Math.abs(distance) > Math.max(48, vertical))
            move(distance > 0 ? 1 : -1);
        }}
      >
        <span className={styles.checkCopy}>
          <strong className={styles.checkCardTitle}>{title}</strong>
          <span className={styles.checkCardNote}>{note}</span>
          <span className={styles.checkMeta}>
            <svg
              aria-hidden="true"
              width="15"
              height="15"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            >
              <circle cx="10" cy="10" r="8" />
              <path d="M10 5.6V10l3 2" />
            </svg>
            <span>
              {by && by + " · "}
              {formatReceivedAt(inquiry.receivedAt, now)}
              {!many && " 접수"}
            </span>
          </span>
        </span>
        {mascot ? (
          <span className={styles.portrait}>
            <Image
              src="/owner/common/deokgu-avatar.png"
              width={108}
              height={135}
              alt=""
            />
          </span>
        ) : (
          <InquiryIcon inquiry={inquiry} />
        )}
        <span className={styles.checkCardAction}>
          {many
            ? "안전 확인 목록 보기"
            : schedule
              ? "변경 요청 보기"
              : "접수 내용 보기"}{" "}
          <Chevron />
        </span>
      </Link>
      {cards.length > 1 && (
        <div className={styles.pager}>
          <button type="button" disabled={!index} onClick={() => move(-1)}>
            <Chevron back />
            이전
          </button>
          <span role="status" aria-live="polite">
            <span className={styles.srOnly}>
              카드 {cards.length}개 중 {index + 1}번째
            </span>
            <span className={styles.pages} aria-hidden="true">
              {cards.length <= 6
                ? cards.map((card, i) => (
                    <i key={card.id} data-current={i === index} />
                  ))
                : `${index + 1} / ${cards.length}`}
            </span>
          </span>
          <button
            type="button"
            disabled={index === cards.length - 1}
            onClick={() => move(1)}
          >
            다음
            <Chevron />
          </button>
        </div>
      )}
    </>
  );
}

function HomeSkeleton() {
  return (
    <div aria-busy="true" className={styles.group}>
      <span className={`${styles.skeleton} ${styles.skeletonShort}`} />
      <span className={styles.skeleton} style={{ height: 200 }} />
      <span className={`${styles.skeleton} ${styles.skeletonShort}`} />
      {[0, 1, 2].map((n) => (
        <div key={n} className={styles.compare} aria-hidden="true">
          <span className={`${styles.skeleton} ${styles.skeletonShort}`} />
          <span className={`${styles.skeleton} ${styles.skeletonMid}`} />
        </div>
      ))}
      <span className={styles.cardTime}>불러오는 중이에요…</span>
    </div>
  );
}
