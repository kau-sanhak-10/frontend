"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Chevron, InquiryIcon } from "../_components/inquiry-icon";
import { useCallback, useEffect, useRef, useState } from "react";
import { OwnerGate } from "../_components/owner-gate";
import { OwnerTabBar } from "../_components/owner-tab-bar";
import { StatusPanel } from "../_components/status-panel";
import auth from "../_components/owner-auth.module.css";
import styles from "../_components/owner-inquiries.module.css";
import {
  loadInquiries,
  type InquirySource,
} from "@/lib/owner-inquiries/source";
import {
  OWNER_CHECK_REASON_LABEL,
  STATUS_LABEL,
  countByTab,
  filterByTab,
  groupOf,
  isSafety,
  splitSafety,
  type InquiryGroup,
  type InquiryTab,
} from "@/lib/owner-inquiries/rules";
import {
  formatReceivedAt,
  formatVisitRange,
} from "@/lib/owner-inquiries/format";
import type { InquirySummary, LoadResult } from "@/lib/owner-inquiries/types";

const TAB_LABEL: Record<InquiryTab, string> = {
  ALL: "전체",
  OWNER_CHECK: "확인 필요",
  IN_PROGRESS: "처리 중",
};

const ROW_REASON = {
  ...OWNER_CHECK_REASON_LABEL,
  CUSTOMER_REQUEST: "직접 상담 요청",
  AI_HANDOFF: "덕구의 확인 요청",
  SCHEDULE_CHANGE: "",
};

const GROUP_ORDER: { key: InquiryGroup; title: string }[] = [
  { key: "OWNER_CHECK", title: "사장님 확인" },
  { key: "AI_INTAKE", title: "덕구가 접수 중" },
  { key: "OWNER_HANDLING", title: "직접 응대 중" },
  { key: "RESERVED", title: "예약 확정" },
  { key: "COMPLETED", title: "처리 완료" },
];

export function InquiryList() {
  return (
    <OwnerGate screenName="접수함">
      {({ source }) => <InquiryListBody source={source} />}
    </OwnerGate>
  );
}

function InquiryListBody({ source }: { source: InquirySource }) {
  const [search, setSearch] = useState<string | null>(null);
  const params = useSearchParams();
  const mode = params.get("safety");
  const safetyGroup =
    mode === "check"
      ? "OWNER_CHECK"
      : mode === "handling"
        ? "OWNER_HANDLING"
        : null;
  const fromHome = params.get("from") === "home";
  const key = params.get("tab");
  const tab = key === "OWNER_CHECK" || key === "IN_PROGRESS" ? key : "ALL";
  const setTab = (value: InquiryTab) => {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", value);
    window.history.replaceState(null, "", url);
  };

  const [result, setResult] = useState<LoadResult<InquirySummary[]> | null>(
    null,
  );
  // 화면의 '오늘·어제' 기준 시각. 불러온 시점으로 고정합니다.
  const [loadedAt, setLoadedAt] = useState(0);
  // 늦게 도착한 이전 조회 결과가 최신 결과를 덮지 않게 합니다.
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setResult(null);
    const res = await loadInquiries(source);
    if (id === requestId.current) {
      setLoadedAt(Date.now());
      setResult(res);
    }
  }, [source]);

  useEffect(() => {
    // 화면에 들어오면 한 번 불러옵니다.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => {
      requestId.current += 1;
    };
  }, [load]);

  const query = search?.trim().toLowerCase();
  const matches = result?.ok
    ? result.data.filter(
        (i) =>
          !query ||
          [i.customerLabel, i.title, i.note, i.reservation?.address, i.id].some(
            (v) => v?.toLowerCase().includes(query),
          ),
      )
    : [];
  const safety = safetyGroup
    ? matches.filter((i) => isSafety(i) && groupOf(i) === safetyGroup)
    : null;
  const back =
    safetyGroup && !fromHome ? `/owner/inquiries?tab=${tab}` : "/owner";
  return (
    <main className={`${auth.page} ${styles.withTabBar} ${styles.homePage}`}>
      <header className={styles.appBar}>
        <Link
          href={back}
          className={auth.backLink}
          aria-label={back === "/owner" ? "홈으로" : "접수함으로"}
        >
          <Chevron back />
        </Link>
        <h1 className={`${auth.headerTitle} ${styles.inboxTitle}`}>
          {safety
            ? mode === "check"
              ? "안전 확인 목록"
              : "직접 응대 중인 안전 문의"
            : "접수함"}
          {safety && result?.ok && <span> {safety.length}건</span>}
        </h1>
        <button
          type="button"
          aria-label="접수 검색"
          aria-expanded={search !== null}
          onClick={() => setSearch(search === null ? "" : null)}
          className={styles.iconButton}
        >
          <Image src="/owner/common/search.svg" width={22} height={22} alt="" />
        </button>
      </header>
      {search !== null && (
        <input
          type="search"
          autoFocus
          aria-label="접수 검색어"
          className={auth.input}
          placeholder="고객명, 증상, 최근 메시지 검색"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}

      {result === null ? (
        <ListSkeleton />
      ) : !result.ok ? (
        <StatusPanel
          tone="error"
          title="접수 목록을 불러오지 못했어요."
          body="잠시 후 다시 시도해 주세요. 접수 내용은 지워지지 않았어요."
        >
          <button
            type="button"
            className={`${auth.button} ${auth.secondary} ${auth.full}`}
            onClick={() => void load()}
          >
            다시 시도
          </button>
        </StatusPanel>
      ) : safety ? (
        safety.length ? (
          <InquiryRows
            items={safety}
            now={loadedAt}
            origin={`safety=${mode}&tab=${tab}${fromHome ? "&from=home" : ""}`}
          />
        ) : (
          <p className={auth.info}>
            {query
              ? "검색 결과가 없어요."
              : mode === "check"
                ? "확인을 기다리는 안전 문의가 없어요."
                : "직접 응대 중인 안전 문의가 없어요."}
          </p>
        )
      ) : result.data.length === 0 ? (
        <EmptyInbox />
      ) : (
        <InquiryTabs
          inquiries={matches}
          query={query ?? ""}
          tab={tab}
          now={loadedAt}
          onTabChange={setTab}
        />
      )}

      <OwnerTabBar current="inquiries" />
    </main>
  );
}

function InquiryTabs({
  query,
  inquiries,
  tab,
  now,
  onTabChange,
}: {
  inquiries: InquirySummary[];
  query: string;
  tab: InquiryTab;
  now: number;
  onTabChange: (tab: InquiryTab) => void;
}) {
  const counts = countByTab(inquiries);
  const visible = filterByTab(inquiries, tab);

  return (
    <>
      <div
        className={`${styles.tabs} ${styles.inboxTabs}`}
        role="tablist"
        aria-label="접수 구분"
      >
        {(Object.keys(TAB_LABEL) as InquiryTab[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`tab-${key}`}
            aria-selected={tab === key}
            aria-controls="inquiry-tabpanel"
            className={styles.tab}
            onClick={() => onTabChange(key)}
          >
            {TAB_LABEL[key]} {counts[key]}
          </button>
        ))}
      </div>

      <div
        id="inquiry-tabpanel"
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        className={styles.inboxGroups}
      >
        {visible.length === 0 ? (
          <p className={auth.info}>
            {query
              ? "검색 결과가 없어요."
              : tab === "OWNER_CHECK"
                ? "지금 사장님이 확인할 접수는 없어요."
                : "지금 처리 중인 접수는 없어요."}
          </p>
        ) : (
          GROUP_ORDER.map(({ key, title }) => {
            const items = visible.filter((i) => groupOf(i) === key);
            if (!items.length) return null;
            const { safety, regular } =
              key === "OWNER_CHECK" || key === "OWNER_HANDLING"
                ? splitSafety(items)
                : { safety: [], regular: items };
            const collapsed =
              key === "AI_INTAKE" &&
              tab === "ALL" &&
              !query &&
              regular.length > 1;
            const origin = "tab=" + tab;
            const summary = safety.length > 0 && (
              <SafetySummary items={safety} now={now} tab={tab} />
            );
            return (
              <div key={key}>
                {key === "OWNER_CHECK" && summary}
                {(regular.length > 0 || key === "OWNER_HANDLING") && (
                  <section className={styles.inboxGroup}>
                    {tab !== "OWNER_CHECK" && <h2>{title}</h2>}
                    {key === "OWNER_HANDLING" && summary}
                    {regular.length > 0 && (
                      <InquiryRows
                        items={collapsed ? regular.slice(0, 1) : regular}
                        now={now}
                        origin={origin}
                      />
                    )}
                    {collapsed && (
                      <details className={styles.more}>
                        <summary>
                          덕구가 접수 중인 나머지 {regular.length - 1}건
                        </summary>
                        <InquiryRows
                          items={regular.slice(1)}
                          now={now}
                          origin={origin}
                        />
                      </details>
                    )}
                  </section>
                )}
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
function InquiryRows({
  items,
  now,
  origin,
}: {
  items: InquirySummary[];
  now: number;
  origin: string;
}) {
  return (
    <ul className={`${styles.cardList} ${styles.inquiryRows}`}>
      {items.map((i) => (
        <li key={i.id}>
          <InquiryCard
            inquiry={i}
            now={now}
            href={`/owner/inquiries/${i.id}?${origin}`}
          />
        </li>
      ))}
    </ul>
  );
}

function InquiryCard({
  inquiry,
  now,
  href,
  total = 1,
}: {
  inquiry: InquirySummary;
  now: number;
  href: string;
  total?: number;
}) {
  const group = groupOf(inquiry);
  const reason = inquiry.ownerCheckReason;
  const reservation = total === 1 ? inquiry.reservation : undefined;
  const safe = isSafety(inquiry);
  const who =
    inquiry.customerLabel === "고객" ? "" : inquiry.customerLabel + "님";
  const request = group === "OWNER_CHECK";
  const title =
    total > 1
      ? `안전 문의 ${total}건`
      : !safe && request && reason === "SCHEDULE_CHANGE"
        ? "방문 시간 변경 요청"
        : inquiry.title;
  const label =
    total > 1
      ? "직접 응대 중"
      : safe
        ? `문의 ${inquiry.id}번 · 안전 확인`
        : [who, request && reason ? ROW_REASON[reason] : STATUS_LABEL[group]]
            .filter(Boolean)
            .join(" · ");
  const received = formatReceivedAt(inquiry.receivedAt, now);
  return (
    <Link href={href} className={styles.intakeRow} prefetch={false}>
      <InquiryIcon inquiry={inquiry} />
      <span className={styles.cardBody}>
        <strong className={styles.cardTitle}>{title}</strong>
        {label && <span className={styles.rowLabel}>{label}</span>}
        {reservation?.changeRequest ? (
          <span className={styles.rowLabel}>
            현재 {formatVisitRange(reservation.startAt, reservation.endAt, now)}{" "}
            · 변경 요청 {reservation.changeRequest.requestedLabel}
          </span>
        ) : (
          reservation && (
            <span className={styles.rowLabel}>
              방문{" "}
              {formatVisitRange(reservation.startAt, reservation.endAt, now)}
            </span>
          )
        )}
        {total === 1 && inquiry.unconfirmedLabels.length > 0 && (
          <span className={styles.unconfirmed}>
            {inquiry.unconfirmedLabels.join(", ")} 미확인
          </span>
        )}
      </span>
      <span className={styles.rowTime} aria-label={received + " 접수"}>
        {received.replace(/^오늘 /, "")}
      </span>
      <Chevron />
    </Link>
  );
}

function SafetySummary({
  items,
  now,
  tab,
}: {
  items: InquirySummary[];
  now: number;
  tab: InquiryTab;
}) {
  const first = items[0];
  const handling = groupOf(first) === "OWNER_HANDLING";
  const many = items.length > 1;
  const href = many
    ? `/owner/inquiries?safety=${handling ? "handling" : "check"}&tab=${tab}`
    : `/owner/inquiries/${first.id}?tab=${tab}`;
  if (handling)
    return (
      <InquiryCard href={href} inquiry={first} now={now} total={items.length} />
    );
  return (
    <Link href={href} className={styles.priority}>
      <InquiryIcon inquiry={first} />
      <span className={styles.cardBody}>
        <strong>안전 확인 요청{many && ` ${items.length}건`}</strong>
        <small>
          {many ? "최근 접수" : `문의 ${first.id}번`} ·{" "}
          {formatReceivedAt(first.receivedAt, now)}
        </small>
      </span>
      <span>
        {many ? "목록 보기" : "문의 보기"}
        <Chevron />
      </span>
    </Link>
  );
}

/** B17 · 접수함 · 새 접수 없음 */
function EmptyInbox() {
  return (
    <>
      <div className={styles.intakeRow}>
        <Image src="/customer/deokgu.png" width={90} height={126} alt="" />
        <div>
          <h2 className={auth.sectionTitle}>아직 새 접수가 없어요.</h2>
          <p className={styles.cardNote}>
            문의 링크를 보내면 덕구가 사진과 증상을 받아둘게요.
          </p>
        </div>
      </div>
      <Link
        href="/owner/link"
        className={`${auth.button} ${auth.primary} ${auth.full}`}
      >
        우리 업체 문의 링크
      </Link>
      <h2 className={auth.sectionTitle}>이미 잡힌 방문 예약</h2>
      <Link href="/owner/schedule" className={styles.menuRow}>
        <Image
          src="/owner/schedule/calendar.svg"
          width={22}
          height={22}
          alt=""
        />
        일정 탭에서 보기
        <Image src="/owner/common/next-18.svg" width={18} height={18} alt="" />
      </Link>
    </>
  );
}

/** 불러오는 중 (피그마 B01-L과 같은 스켈레톤) */
function ListSkeleton() {
  return (
    <div className={styles.groups} aria-busy="true" aria-live="polite">
      <span className={styles.srOnly}>불러오는 중이에요…</span>
      {[0, 1, 2].map((n) => (
        <div key={n} className={styles.skeletonCard} aria-hidden="true">
          <span className={`${styles.skeleton} ${styles.skeletonShort}`} />
          <span className={styles.skeleton} />
          <span className={`${styles.skeleton} ${styles.skeletonMid}`} />
        </div>
      ))}
    </div>
  );
}
