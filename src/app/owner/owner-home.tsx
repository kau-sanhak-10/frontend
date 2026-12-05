"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback } from "react";
import { OwnerGate } from "./_components/owner-gate";
import { OwnerTabBar } from "./_components/owner-tab-bar";
import { StatusPanel } from "./_components/status-panel";
import { useLoad } from "./_components/use-load";
import auth from "./_components/owner-auth.module.css";
import styles from "./_components/owner-inquiries.module.css";
import {
  loadInquiries,
  type InquirySource,
} from "@/lib/owner-inquiries/source";
import {
  OWNER_CHECK_REASON_LABEL,
  countByTab,
  filterByTab,
  todayVisits,
} from "@/lib/owner-inquiries/rules";
import {
  areaOf,
  formatClock,
  formatMonthDay,
  formatTodayHeader,
} from "@/lib/owner-inquiries/format";
import type { InquirySummary } from "@/lib/owner-inquiries/types";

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
  const fetcher = useCallback(() => loadInquiries(source), [source]);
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
        <nav className={styles.appBarActions} aria-label="계정과 알림">
          <Link href="/owner/account" className={styles.appBarText}>
            내 계정
          </Link>
          <Link
            href="/owner/notifications"
            className={styles.iconButton}
            aria-label="알림"
          >
            <Image src="/owner/common/bell.svg" width={22} height={22} alt="" />
          </Link>
        </nav>
      </header>

      {result === null ? (
        <HomeSkeleton />
      ) : !result.ok ? (
        <StatusPanel
          tone="error"
          title="오늘 할 일을 불러오지 못했어요."
          body="잠시 후 다시 시도해 주세요. 접수 내용은 지워지지 않았어요."
        >
          <button
            type="button"
            className={`${auth.button} ${auth.secondary} ${auth.full}`}
            onClick={() => void reload()}
          >
            다시 시도
          </button>
        </StatusPanel>
      ) : (
        <HomeContent
          inquiries={result.data}
          businessName={businessName}
          now={loadedAt}
        />
      )}

      <OwnerTabBar current="today" />
    </main>
  );
}

function HomeContent({
  inquiries,
  businessName,
  now,
}: {
  inquiries: InquirySummary[];
  businessName: string;
  now: number;
}) {
  // 홈 건수와 접수함 '확인 필요' 탭 건수는 같은 함수로 셉니다.
  const counts = countByTab(inquiries);
  const checks = filterByTab(inquiries, "OWNER_CHECK");
  const visits = todayVisits(inquiries, now);
  const remaining = visits.filter((v) => v.reservation!.endAt > now).length;
  const intakeCount = inquiries.filter((i) => i.status === "AI_INTAKE").length;

  // 다음에 갈 방문(아직 끝나지 않은 첫 방문)을 주황색 점으로 표시합니다.
  const nextVisitId = visits.find((v) => v.reservation!.endAt > now)?.id;

  return (
    <>
      <div className={styles.bizRow}>
        <h1 className={styles.bizName}>{businessName}</h1>
        <p className={styles.bizDate}>{formatTodayHeader(now)}</p>
      </div>

      <section className={styles.homeSection} aria-labelledby="home-checks">
        <div className={styles.homeSectionHeader}>
          <h2 id="home-checks" className={styles.homeSectionTitle}>
            확인할 일
          </h2>
          <Link href="/owner/inquiries" className={styles.homeSectionLink}>
            {counts.OWNER_CHECK}건 · 전체 보기
          </Link>
        </div>
        {checks.length === 0 ? (
          <p className={auth.info}>
            지금 확인할 일은 없어요. 새 문의는 덕구가 먼저 접수해요.
          </p>
        ) : (
          // 확인할 일이 여러 건이면 좌우로 넘겨 봅니다. (피그마 B01)
          <ul className={styles.checkScroller}>
            {checks.map((inquiry) => (
              <li key={inquiry.id} className={styles.checkScrollerItem}>
                <CheckCard inquiry={inquiry} />
              </li>
            ))}
          </ul>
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
              const reservation = visit.reservation!;
              const area = areaOf(reservation.address);
              const place = reservation.address.slice(area.length).trim();
              return (
                <li key={visit.id}>
                  <Link
                    href={`/owner/inquiries/${visit.id}`}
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
                        {reservation.changeRequest ? (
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
                        <span className={styles.timelinePlace}>{place}</span>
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
            {intakeCount === 0
              ? "지금 접수 중인 문의는 없어요"
              : `${intakeCount}건 · 사진·증상 확인 중`}
          </span>
        </span>
        <Image src="/owner/common/next-18.svg" width={18} height={18} alt="" />
      </Link>

      <Link href="/owner/link" className={`${auth.card} ${styles.plainLink}`}>
        <span className={auth.cardLabel}>우리 업체 문의 링크</span>
        <span className={auth.cardValue}>고객에게 링크 보내기 ›</span>
      </Link>
    </>
  );
}

/** 요청 문구('내일 · 오후')를 날짜와 시간대 두 줄로 나눕니다. */
function splitRequested(label: string): [string, string] {
  const [day, ...rest] = label.split(" · ");
  return [day ?? label, rest.join(" · ")];
}

function CheckCard({ inquiry }: { inquiry: InquirySummary }) {
  const reason = inquiry.ownerCheckReason!;
  const reservation = inquiry.reservation;
  const change = reservation?.changeRequest;
  const isSchedule = reason === "SCHEDULE_CHANGE" && reservation && change;

  return (
    <div className={styles.checkCard}>
      <div className={styles.checkCardTop}>
        <span className={styles.checkCardTitle}>
          {OWNER_CHECK_REASON_LABEL[reason]}
        </span>
        <span className={styles.checkCardCustomer}>
          {inquiry.customerLabel}님
        </span>
      </div>
      {isSchedule ? (
        <>
          <div className={styles.compare}>
            <span className={styles.compareBox}>
              <span className={styles.compareLabel}>현재</span>
              <span className={styles.compareDay}>
                {formatMonthDay(reservation.startAt)}
              </span>
              <strong className={styles.compareTime}>
                {formatClock(reservation.startAt)}
              </strong>
            </span>
            <Image
              src="/owner/common/next-16.svg"
              width={16}
              height={16}
              alt="→"
            />
            <span className={`${styles.compareBox} ${styles.compareRequested}`}>
              <span className={styles.compareLabel}>요청</span>
              <span className={styles.compareDay}>
                {splitRequested(change.requestedLabel)[0]}
              </span>
              <strong className={styles.compareTime}>
                {splitRequested(change.requestedLabel)[1] || "시간 미정"}
              </strong>
            </span>
          </div>
          <p className={styles.checkCardNote}>
            변경 시간이 확정되기 전까지 지금 예약은 유지돼요.
          </p>
        </>
      ) : (
        <>
          <p className={styles.checkCardSubject}>{inquiry.title}</p>
          <p className={styles.checkCardNote}>{inquiry.note}</p>
        </>
      )}
      <Link
        href={`/owner/inquiries/${inquiry.id}`}
        className={styles.checkCardAction}
        aria-label={`${inquiry.customerLabel} 문의 확인하기`}
      >
        {isSchedule ? "시간 선택" : "확인하기"}
      </Link>
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div aria-busy="true" className={styles.groups}>
      <span className={styles.srOnly}>오늘 할 일을 불러오는 중이에요.</span>
      {[0, 1, 2].map((n) => (
        <div key={n} className={styles.skeletonCard} aria-hidden="true">
          <span className={`${styles.skeleton} ${styles.skeletonShort}`} />
          <span className={`${styles.skeleton} ${styles.skeletonMid}`} />
          <span className={styles.skeleton} />
        </div>
      ))}
    </div>
  );
}
