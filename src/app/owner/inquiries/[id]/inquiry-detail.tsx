"use client";

import type { InquirySource } from "@/lib/owner-inquiries/source";

import { useRef } from "react";
import Image from "next/image";
import { workCategories } from "@/lib/owner-settings";
import { Chevron, InquiryIcon } from "../../_components/inquiry-icon";
import Link from "next/link";
import { scheduleReturnHref } from "@/lib/owner-schedule-api";
import { notificationListHref } from "@/lib/owner-work/rules";
import { useSearchParams } from "next/navigation";
import { OwnerGate } from "../../_components/owner-gate";
import { OwnerPhoto, PhotoRefreshContext } from "../../_components/owner-photo";
import auth from "../../_components/owner-auth.module.css";
import styles from "../../_components/owner-inquiries.module.css";
import { DetailError, DetailSkeleton } from "./detail-states";
import { useInquiryDetail } from "./use-inquiry-detail";
import {
  canBookFromInquiry,
  OWNER_CHECK_REASON_LABEL,
  SOURCE_LABEL,
  displayValue,
  isSafety,
} from "@/lib/owner-inquiries/rules";
import {
  formatReceivedAt,
  formatVisitRange,
} from "@/lib/owner-inquiries/format";
import type {
  InquiryDetail,
  InquiryPhoto,
  SummaryEvidence,
  SummaryField,
} from "@/lib/owner-inquiries/types";

export function InquiryDetailView({ inquiryId }: { inquiryId: string }) {
  return (
    <OwnerGate screenName="접수 상세">
      {({ source }) => <DetailBody source={source} inquiryId={inquiryId} />}
    </OwnerGate>
  );
}

function DetailBody({
  source,
  inquiryId,
}: {
  source: InquirySource;
  inquiryId: string;
}) {
  const params = useSearchParams();
  const safety = params.get("safety");
  const fromHome = params.get("from") === "home";
  const tab = params.get("tab");
  const backParams = new URLSearchParams();
  if (tab === "OWNER_CHECK" || tab === "IN_PROGRESS")
    backParams.set("tab", tab);
  if (safety === "check" || safety === "handling") {
    backParams.set("safety", safety);
    if (fromHome) backParams.set("from", "home");
  }
  const fromAlerts = params.get("from") === "notifications";
  const schedule = scheduleReturnHref(params);
  const back =
    schedule ??
    (fromAlerts
      ? notificationListHref(params)
      : backParams.size
        ? "/owner/inquiries?" + backParams.toString()
        : fromHome
          ? "/owner"
          : "/owner/inquiries");
  const { result, loadedAt, reload, refresh } = useInquiryDetail(
    source,
    inquiryId,
  );

  return (
    <main className={`${auth.page} ${styles.ownerDetail} ${styles.receipt}`}>
      <header className={styles.detailHeader}>
        <Link
          href={back}
          className={auth.backLink}
          aria-label={
            schedule
              ? "일정으로 돌아가기"
              : fromAlerts
                ? "알림으로 돌아가기"
                : back === "/owner"
                  ? "홈으로 돌아가기"
                  : backParams.has("safety")
                    ? "안전 문의 목록으로 돌아가기"
                    : "접수함으로 돌아가기"
          }
        >
          <Chevron back />
        </Link>
        <h1 className={auth.headerTitle}>
          {result?.ok ? `접수 #${result.data.id}` : "접수 상세"}
        </h1>
        {result?.ok && (
          <span className={styles.cardTime}>
            {formatReceivedAt(result.data.receivedAt, loadedAt)} 접수
          </span>
        )}
      </header>

      {result === null ? (
        <DetailSkeleton />
      ) : !result.ok ? (
        <DetailError code={result.code} onRetry={() => void reload()} />
      ) : (
        <PhotoRefreshContext.Provider value={() => void refresh()}>
          <DetailContent inquiry={result.data} now={loadedAt} />
        </PhotoRefreshContext.Provider>
      )}
    </main>
  );
}

function DetailContent({
  inquiry,
  now,
}: {
  inquiry: InquiryDetail;
  now: number;
}) {
  const {
    reservation: visit,
    photos,
    summary,
    ownerCheckReason: reason,
  } = inquiry;
  const safe = isSafety(inquiry);
  const workDialog = useRef<HTMLDialogElement>(null);
  const safetyDialog = useRef<HTMLDialogElement>(null);
  const work = inquiry.workCategory && workCategories[inquiry.workCategory];
  const book = canBookFromInquiry(inquiry)
    ? `/owner/schedule?add=visit&inquiryId=${encodeURIComponent(inquiry.id)}`
    : undefined;
  const visitLink = visit?.id != null ? `/owner/visits/${visit.id}` : undefined;
  const workLink = book ?? visitLink;
  const timeLink =
    !inquiry.closed &&
    visit?.status === "CONFIRMED" &&
    visit.id != null &&
    visit.startAt > now &&
    inquiry.businessId === "live"
      ? `/owner/schedule?change=${visit.id}`
      : book;
  const chat = `/owner/inquiries/${inquiry.id}/chat`;
  const schedule = reason === "SCHEDULE_CHANGE" || !!visit?.changeRequest;
  const title = safe
    ? "안전 확인 요청"
    : schedule
      ? "방문 시간 변경 요청"
      : inquiry.title;
  const note = inquiry.closed
    ? "종료된 문의예요."
    : safe || schedule
      ? inquiry.title
      : reason === "AI_HANDOFF"
        ? "덕구가 확인을 요청했어요."
        : reason === "CUSTOMER_REQUEST"
          ? "고객이 직접 상담을 요청했어요."
          : inquiry.note || (reason && OWNER_CHECK_REASON_LABEL[reason]);
  const photoById = new Map(photos.map((p) => [p.id, p]));
  const field = (key: SummaryField["key"]) =>
    summary.find((f) => f.key === key);
  const reading = (key: SummaryField["key"], label: string) => {
    const item = field(key);
    return item ? (
      <SummaryRow field={item} label={label} photoById={photoById} />
    ) : (
      <Datum label={label} />
    );
  };
  const symptom = field("symptom");
  const showSummary =
    symptom &&
    (symptom.conflict ||
      symptom.history?.length ||
      symptom.reason ||
      (symptom.value !== title &&
        symptom.value !== inquiry.customerDescription));
  const address = inquiry.visitAddress ?? visit?.address;
  const status = visit?.changeRequest
    ? "시간 변경 요청"
    : visit?.status === "REQUESTED"
      ? "예약 요청"
      : visit?.status === "CANCELED"
        ? "예약 취소"
        : visit?.status === "COMPLETED"
          ? "작업 완료"
          : visit?.status === "CONFIRMED" || inquiry.status === "RESERVED"
            ? "예약 확정"
            : inquiry.closed
              ? "문의 종료"
              : inquiry.status === "COMPLETED"
                ? "처리 완료"
                : null;
  const safetyText = safe ? "안전 신호 감지" : "감지된 신호 없음";
  const showSafety = () => safetyDialog.current?.showModal();

  return (
    <>
      <aside className={styles.checkCard} aria-label="문의 요약">
        <div className={styles.checkCopy}>
          <strong className={styles.checkCardTitle}>{title}</strong>
          {note && note !== title && (
            <span className={styles.checkCardNote}>{note}</span>
          )}
        </div>
        {!safe &&
        !schedule &&
        (reason === "AI_HANDOFF" ||
          reason === "REQUIRED_INFO_MISSING" ||
          inquiry.status === "AI_INTAKE") ? (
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
      </aside>
      <section className={styles.receiptBlock}>
        <h2>증상 및 작업</h2>
        {inquiry.summaryUpdatedAt === null && (
          <p className={auth.info} role="status">
            접수 요약을 만들지 못했어요. 대화와 사진은 그대로 볼 수 있어요.
          </p>
        )}
        <dl className={styles.fieldList}>
          {inquiry.customerDescription && (
            <Datum label="고객 증상">“{inquiry.customerDescription}”</Datum>
          )}
          {(!inquiry.customerDescription || showSummary) &&
            reading(
              "symptom",
              inquiry.customerDescription ? "증상 요약" : "고객 증상",
            )}
          <Datum label="작업 유형" href={workLink}>
            {work || (
              <>
                미정{" "}
                {!inquiry.closed && (
                  <span className={`${styles.badge} ${styles.badgeAttention}`}>
                    확인 필요
                  </span>
                )}
              </>
            )}
          </Datum>
          <Datum label="안전 확인">
            <button
              type="button"
              onClick={showSafety}
              className={safe ? styles.critical : undefined}
            >
              {safetyText}
              <Chevron />
            </button>
          </Datum>
        </dl>
      </section>
      <section className={styles.receiptBlock}>
        <h2>
          사진 및 기기 정보
          <Link
            className={styles.headerAction}
            aria-label="접수 정보 수정"
            href={`/owner/inquiries/${inquiry.id}/edit`}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m4 16 13-13 4 4-13 13-5 1zM14 6l4 4" />
            </svg>{" "}
            수정
          </Link>
        </h2>
        <div className={styles.readings}>
          <section className={styles.photoGallery} aria-label="고객 사진">
            {photos.length ? (
              photos.map((photo) => (
                <OwnerPhoto key={`${photo.id}:${photo.url}`} photo={photo} />
              ))
            ) : (
              <span className={styles.photoThumb}>사진 없음</span>
            )}
          </section>
          <dl className={styles.fieldList}>
            {reading("manufacturer", "제조사")}
            {reading("controllerModel", "조절기 모델")}
            {reading("errorCode", "오류코드")}
          </dl>
        </div>
        {field("model") || field("boilerType") || field("expectedCause") ? (
          <dl className={styles.fieldList}>
            {reading("model", "본체 모델")}
            {reading("boilerType", "종류")}
            {field("expectedCause") && reading("expectedCause", "예상 원인")}
          </dl>
        ) : (
          <p className={styles.cardNote}>보일러 본체 정보 없음</p>
        )}
      </section>

      <section className={styles.receiptBlock}>
        <h2>
          고객 및 방문 정보
          {status && (
            <span
              className={`${styles.badge} ${status === "예약 확정" ? styles.badgeSuccess : ""}`}
            >
              {status}
            </span>
          )}
        </h2>
        <dl className={styles.fieldList}>
          <Datum label="고객명">{inquiry.customerLabel}</Datum>
          <Datum label="연락처">{inquiry.maskedPhone}</Datum>
          {address && address !== field("address")?.value && (
            <Datum label="방문 주소">{address}</Datum>
          )}
          {(!address || field("address")) &&
            reading(
              "address",
              address && address !== field("address")?.value
                ? "접수 주소"
                : "방문 주소",
            )}
          {visit && (
            <Datum
              label={visit.status === "REQUESTED" ? "요청 시간" : "방문 시간"}
              href={timeLink}
            >
              {formatVisitRange(visit.startAt, visit.endAt, now)}
            </Datum>
          )}
          {visit?.changeRequest ? (
            <Datum label="고객 요청">
              {visit.changeRequest.requestedLabel}
            </Datum>
          ) : !visit && inquiry.requestedTime ? (
            <Datum label="희망 시간">{inquiry.requestedTime}</Datum>
          ) : (
            (field("preferredTime") || !visit) &&
            reading("preferredTime", "희망 시간")
          )}
        </dl>
        {visit?.changeRequest && (
          <p className={auth.hint}>
            변경 시간이 확정되기 전까지 기존 예약은 유지돼요.
          </p>
        )}
        {visitLink && (
          <Link className={styles.checkCardAction} href={visitLink}>
            예약 확인 <Chevron />
          </Link>
        )}
        {book && (
          <Link href={book} className={styles.checkCardAction}>
            이 문의로 예약 잡기 <Chevron />
          </Link>
        )}
      </section>
      <nav className={styles.tools} aria-label="접수 처리">
        <Tool
          href={workLink}
          onClick={() => workDialog.current?.showModal()}
          className={
            !work && !inquiry.closed && !safe ? styles.emphasis : undefined
          }
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5h3a1 1 0 0 1 1 1v15H5V5h4M9 3h6v4H9zM9 14l2 2 4-5" />
          </svg>
          작업 확인
        </Tool>
        <Tool
          href={timeLink}
          onClick={() => workDialog.current?.showModal()}
          className={schedule ? styles.emphasis : undefined}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M7 3v4m10-4v4M3 10h18M8 15h8" />
          </svg>
          시간 변경
        </Tool>
        <Link href={chat}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 19 3 22l1-6a8 8 0 0 1 7-13h2a8 8 0 0 1 0 16zM8 11h.1m3.9 0h.1m3.9 0h.1" />
          </svg>
          {inquiry.closed ? "대화 기록" : "직접 상담"}
        </Link>
        <button
          type="button"
          onClick={showSafety}
          className={safe ? styles.critical : undefined}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m12 2 8 3v6q0 7-8 11-8-4-8-11V5zM12 8v5m0 3v.1" />
          </svg>
          안전 확인
        </button>
      </nav>
      <dialog
        ref={workDialog}
        className={styles.safetyDialog}
        aria-labelledby="work-title"
      >
        <h2 id="work-title">작업 및 방문 시간</h2>
        <p>작업 유형 · {work || "미정"}</p>
        <p>
          방문 시간 ·{" "}
          {visit
            ? formatVisitRange(visit.startAt, visit.endAt, now)
            : inquiry.requestedTime || "미정"}
        </p>
        <p>
          {inquiry.closed || inquiry.status === "COMPLETED"
            ? "종료된 문의는 예약을 변경할 수 없어요."
            : visit && visit.status !== "CANCELED"
              ? "아직 방문하지 않은 확정 예약만 시간 변경을 제안할 수 있어요."
              : inquiry.businessId !== "live"
                ? "예시 문의에서는 예약을 변경할 수 없어요."
                : "덕구가 접수 중이에요. 직접 상담을 시작한 뒤 작업 유형과 방문 시간을 정할 수 있어요."}
        </p>
        <form method="dialog">
          <button className={`${auth.button} ${auth.secondary} ${auth.full}`}>
            닫기
          </button>
        </form>
      </dialog>
      <dialog
        ref={safetyDialog}
        className={styles.safetyDialog}
        aria-labelledby="safety-title"
      >
        <h2 id="safety-title">안전 확인</h2>
        <strong className={safe ? styles.critical : undefined}>
          {safetyText}
        </strong>
        {inquiry.note && <p>{inquiry.note}</p>}
        {inquiry.customerDescription && (
          <p>고객 증상 · {inquiry.customerDescription}</p>
        )}
        {safe && !inquiry.closed && (
          <Link className={styles.checkCardAction} href={chat}>
            고객에게 확인하기 <Chevron />
          </Link>
        )}
        <form method="dialog">
          <button className={`${auth.button} ${auth.secondary} ${auth.full}`}>
            닫기
          </button>
        </form>
      </dialog>
    </>
  );
}

function Tool({
  href,
  onClick,
  children,
  className,
}: {
  href?: string;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  return href ? (
    <Link href={href} className={className}>
      {children}
    </Link>
  ) : (
    <button type="button" className={className} onClick={onClick}>
      {children}
    </button>
  );
}

function Datum({
  label,
  href,
  children,
}: {
  label: string;
  href?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.field}>
      <dt className={styles.fieldLabel}>{label}</dt>
      <dd className={styles.fieldValue}>
        {href ? (
          <Link href={href}>
            {children}
            <Chevron />
          </Link>
        ) : (
          children || <span className={styles.unconfirmed}>미확인</span>
        )}
      </dd>
    </div>
  );
}

function SummaryRow({
  field,
  label,
  photoById,
}: {
  field: SummaryField;
  label: string;
  photoById: Map<string, InquiryPhoto>;
}) {
  const unconfirmed = field.state === "UNCONFIRMED" || field.value === null;
  const interpretation = field.state === "INTERPRETATION";
  const official = field.officialErrorCode;

  return (
    <div className={styles.field}>
      <dt className={styles.fieldLabel}>
        {label}
        {!field.conflict &&
          !interpretation &&
          !field.evidence &&
          field.source !== "NONE" && (
            <span className={styles.fieldSource}>
              {SOURCE_LABEL[field.source]}
            </span>
          )}
      </dt>
      <dd
        className={`${styles.fieldValue} ${unconfirmed ? styles.unconfirmed : ""}`}
      >
        {displayValue(field)}
        {interpretation ? (
          <span className={styles.interpretTag}>매뉴얼 해석</span>
        ) : null}
      </dd>
      {field.history?.length ? (
        <dd className={styles.fieldNote}>
          {field.source === "OWNER" && !unconfirmed
            ? "사장님이 고친 값이에요 · 고치기 전:"
            : "처음 받은 값:"}{" "}
          {field.history.at(-1)?.value ?? "미확인"}
        </dd>
      ) : null}
      {field.reason || field.evidence || field.conflict ? (
        <dd className={styles.fieldNote}>
          {field.reason ? <span>{field.reason}</span> : null}
          {field.conflict ? (
            <details className={styles.evidence}>
              <summary>서로 다른 값 보기</summary>
              {field.conflict.map(({ source, value, evidence }, index) => (
                <div key={`${source}-${index}`}>
                  <p>
                    {SOURCE_LABEL[source]}: {value}
                  </p>
                  {evidence ? (
                    <EvidenceText evidence={evidence} photoById={photoById} />
                  ) : null}
                </div>
              ))}
            </details>
          ) : field.evidence ? (
            <details className={styles.evidence}>
              <summary>
                {field.evidence.type === "MESSAGE"
                  ? "고객이 한 말 보기"
                  : field.evidence.type === "MANUAL"
                    ? "매뉴얼 근거 보기"
                    : "사진 보기"}
              </summary>
              <EvidenceText evidence={field.evidence} photoById={photoById} />
            </details>
          ) : null}
        </dd>
      ) : null}
      {official && (
        <dd className={styles.fieldNote}>
          {official.status === "MATCHED" ? (
            <details className={styles.evidence}>
              <summary>공식 설명 · {official.title}</summary>
              {official.description && <p>{official.description}</p>}
              <p>
                {official.manual.productName} {official.manual.documentName}
                <br />
                {official.manual.documentVersion} · {official.manual.page}쪽 ·{" "}
                <a
                  href={official.manual.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  제조사 자료실
                </a>
              </p>
            </details>
          ) : (
            "공식 설명 미확인"
          )}
        </dd>
      )}
    </div>
  );
}

function EvidenceText({
  evidence: ev,
  photoById,
}: {
  evidence: SummaryEvidence;
  photoById: Map<string, InquiryPhoto>;
}) {
  if (ev.type === "MESSAGE") return <p>고객 메시지: “{ev.quote}”</p>;
  if (ev.type === "MANUAL") {
    return (
      <p>
        {ev.title} · {ev.location}
      </p>
    );
  }
  const photo = photoById.get(ev.photoId);
  return photo ? (
    <OwnerPhoto key={photo.url} photo={photo} />
  ) : (
    <p>사진을 찾을 수 없어요.</p>
  );
}
