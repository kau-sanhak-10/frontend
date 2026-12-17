"use client";

import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { scheduleReturnHref } from "@/lib/owner-schedule-api";
import { useCallback, useState } from "react";
import { OwnerGate } from "../../_components/owner-gate";
import { StatusPanel } from "../../_components/status-panel";
import { useLoad } from "../../_components/use-load";
import auth from "../../_components/owner-auth.module.css";
import { Chevron } from "../../_components/inquiry-icon";
import styles from "../../_components/owner-inquiries.module.css";
import work from "../../_components/owner-work.module.css";
import { DetailSkeleton } from "../../inquiries/[id]/detail-states";
import { VisitCompletion } from "./visit-completion";
import { VisitFees } from "./visit-fees";
import { VisitNote } from "./visit-note";
import { formatVisitRange } from "@/lib/owner-inquiries/format";
import { displayValue } from "@/lib/owner-inquiries/rules";
import {
  loadInquiryDetail,
  type InquirySource,
} from "@/lib/owner-inquiries/source";
import {
  VISIT_STATUS_LABEL,
  notificationListHref,
} from "@/lib/owner-work/rules";
import { loadVisit } from "@/lib/owner-work/source";
import type { Visit } from "@/lib/owner-work/types";

/** 방문 작업 상세 (B-23·B-24·B-25) */
export function VisitDetailView({ visitId }: { visitId: string }) {
  const params = useSearchParams();
  const from = params.get("from");
  const schedule = scheduleReturnHref(params);
  const back =
    schedule ??
    (from === "notifications"
      ? notificationListHref(params)
      : from === "home"
        ? "/owner"
        : "/owner/visits");
  const label = schedule
    ? "일정으로 돌아가기"
    : from === "notifications"
      ? "알림으로 돌아가기"
      : from === "home"
        ? "홈으로 돌아가기"
        : "방문 일정으로 돌아가기";
  return (
    <OwnerGate screenName="방문 작업">
      {({ source }) => (
        <main className={auth.page}>
          <header className={styles.detailHeader}>
            <Link href={back} className={auth.backLink} aria-label={label}>
              <Chevron back />
            </Link>
            <h1 className={auth.headerTitle}>방문 작업</h1>
          </header>
          <VisitBody
            key={visitId}
            source={source}
            visitId={visitId}
            back={back}
            label={label}
          />
        </main>
      )}
    </OwnerGate>
  );
}

function VisitBody({
  back,
  label,
  source,
  visitId,
}: {
  back: string;
  label: string;
  source: InquirySource;
  visitId: string;
}) {
  const fetcher = useCallback(
    () => loadVisit(source, visitId),
    [source, visitId],
  );
  const { result, loadedAt, reload } = useLoad(fetcher);
  // 완료·정정 후 서버가 돌려준 최신 예약 (다시 불러오면 비웁니다)
  const [updated, setUpdated] = useState<Visit | null>(null);

  if (result === null) return <DetailSkeleton />;
  if (!result.ok) {
    return result.code === "NOT_FOUND" ? (
      <StatusPanel
        title="방문 작업을 찾을 수 없어요."
        body="취소됐거나 볼 수 있는 권한이 없는 예약이에요."
      >
        <Link
          href={back}
          className={`${auth.button} ${auth.secondary} ${auth.full}`}
        >
          {label}
        </Link>
      </StatusPanel>
    ) : (
      <StatusPanel
        tone="error"
        title="방문 작업을 불러오지 못했어요."
        body="잠시 후 다시 시도해 주세요."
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

  const visit = updated?.id === result.data.id ? updated : result.data;

  return (
    <div className={work.visit}>
      <section aria-labelledby="visit-info">
        <div className={work.sectionHead}>
          <h2 id="visit-info" className={auth.title}>
            {formatVisitRange(visit.startAt, visit.endAt, loadedAt)}
          </h2>
          <span
            className={`${styles.badge} ${visit.status === "CONFIRMED" || visit.status === "COMPLETED" ? styles.badgeSuccess : ""}`}
          >
            {VISIT_STATUS_LABEL[visit.status]}
          </span>
        </div>
        <div className={work.customer}>
          <strong>
            {visit.customerLabel} · {visit.workType}
          </strong>
          {visit.contactPhone ? (
            <a
              href={`tel:${visit.contactPhone.replaceAll("-", "")}`}
              aria-label={`고객에게 전화 ${visit.contactPhone}`}
            >
              전화 {visit.contactPhone}
            </a>
          ) : (
            <span className={auth.hint}>연락처 없음</span>
          )}
        </div>
        <p className={work.address}>
          {visit.address}
          {visit.addressDetail ? ` ${visit.addressDetail}` : ""}
        </p>
        {visit.accessNote && (
          <p className={work.access}>
            출입 안내 · <span>{visit.accessNote}</span>
          </p>
        )}
      </section>

      {visit.inquiryId && (
        <InquiryInfo source={source} inquiryId={visit.inquiryId} />
      )}
      {visit.status !== "CANCELED" && <VisitFees />}

      <VisitNote source={source} visitId={visit.id} />

      <VisitCompletion source={source} visit={visit} onChanged={setUpdated} />
    </div>
  );
}

// 증상만 먼저 보여 주고 사진 원본과 제품 정보는 접수 상세로 연결합니다.
function InquiryInfo({
  source,
  inquiryId,
}: {
  source: InquirySource;
  inquiryId: string;
}) {
  const fetcher = useCallback(
    () => loadInquiryDetail(source, inquiryId),
    [source, inquiryId],
  );
  const { result, reload } = useLoad(fetcher);

  if (result === null) {
    return (
      <p className={auth.info} aria-busy="true">
        고객 문의를 불러오는 중이에요…
      </p>
    );
  }
  if (!result.ok) {
    // 문의를 못 불러와도 방문 정보·메모·완료 처리는 그대로 쓸 수 있게 둡니다.
    return (
      <div className={auth.notice} role="alert">
        고객 문의를 불러오지 못했어요.{" "}
        <button
          type="button"
          className={`${auth.button} ${auth.secondary} ${auth.small}`}
          onClick={() => void reload()}
        >
          다시 시도
        </button>
      </div>
    );
  }

  const inquiry = result.data;
  const symptom = inquiry.summary.find((f) => f.key === "symptom");

  return (
    <section className={work.brief} aria-label="고객 문의">
      <p>{symptom ? displayValue(symptom) : inquiry.customerDescription}</p>
      <div className={work.sectionHead}>
        <Link href={`/owner/inquiries/${encodeURIComponent(inquiry.id)}`}>
          접수 상세
          {inquiry.photos.length > 0 &&
            ` · 사진 ${inquiry.photos.length}장`}{" "}
          <Chevron />
        </Link>
        {!inquiry.closed && inquiry.reservation?.status === "CONFIRMED" && (
          <Link
            href={`/owner/inquiries/${encodeURIComponent(inquiry.id)}/chat`}
          >
            고객 채팅
          </Link>
        )}
      </div>
    </section>
  );
}
