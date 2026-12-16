"use client";

import type { InquirySource } from "@/lib/owner-inquiries/source";

import Link from "next/link";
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
  STATUS_LABEL,
  displayValue,
  groupMissing,
  groupOf,
  splitSummary,
} from "@/lib/owner-inquiries/rules";
import {
  formatClock,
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
  const back = fromAlerts
    ? notificationListHref(params)
    : backParams.size
      ? "/owner/inquiries?" + backParams.toString()
      : fromHome
        ? "/owner"
        : "/owner/inquiries";
  const { result, loadedAt, reload, refresh } = useInquiryDetail(
    source,
    inquiryId,
  );

  return (
    <main className={`${auth.page} ${styles.ownerDetail}`}>
      <header className={styles.detailHeader}>
        <Link
          href={back}
          className={auth.backLink}
          aria-label={
            fromAlerts
              ? "알림으로 돌아가기"
              : back === "/owner"
                ? "홈으로 돌아가기"
                : backParams.has("safety")
                  ? "안전 문의 목록으로 돌아가기"
                  : "접수함으로 돌아가기"
          }
        >
          ‹
        </Link>
        <h1 className={auth.headerTitle}>접수 상세</h1>
        {result?.ok ? (
          <Link
            href={`/owner/inquiries/${inquiryId}/chat`}
            className={`${styles.headerAction} ${styles.headerActionOutlined}`}
          >
            {!result.data.closed &&
            result.data.reservation?.status === "CONFIRMED"
              ? "고객 채팅"
              : "대화"}
          </Link>
        ) : null}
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
  const { product, intake } = splitSummary(inquiry.summary);
  const group = groupOf(inquiry);
  const photoById = new Map(inquiry.photos.map((p) => [p.id, p]));
  const address = inquiry.visitAddress ?? inquiry.reservation?.address;
  const addressField = intake.find(
    (f) =>
      inquiry.summaryUpdatedAt !== null &&
      f.key === "address" &&
      f.state === "CONFIRMED" &&
      f.value === address,
  );
  const otherFields = intake.filter(
    (f) => !inquiry.reservation || f !== addressField,
  );

  return (
    <>
      <section className={styles.detailTitle}>
        <div className={styles.cardTop}>
          <h2 className={styles.detailName}>
            {inquiry.customerLabel} · {inquiry.title}
          </h2>
          <span
            className={`${styles.badge} ${group === "OWNER_CHECK" ? styles.badgeAttention : group === "RESERVED" ? styles.badgeSuccess : ""}`}
          >
            {STATUS_LABEL[group]}
          </span>
        </div>
        <p className={styles.cardTime}>
          {formatReceivedAt(inquiry.receivedAt, now)} 접수
          {inquiry.closed
            ? " · 문의 종료"
            : inquiry.handler === "OWNER" && group !== "OWNER_HANDLING"
              ? " · 직접 응대 중"
              : null}
          {inquiry.summaryUpdatedAt !== null && (
            <> · 덕구 정리 {formatClock(inquiry.summaryUpdatedAt)}</>
          )}
        </p>
      </section>

      {inquiry.status === "OWNER_CHECK" && inquiry.ownerCheckReason ? (
        <p className={auth.notice} role="status">
          <strong>{OWNER_CHECK_REASON_LABEL[inquiry.ownerCheckReason]}</strong>{" "}
          {inquiry.note}
        </p>
      ) : null}

      {inquiry.summaryUpdatedAt === null ? (
        <p className={auth.info} role="status">
          접수 요약을 만들지 못했어요. 대화와 사진은 그대로 볼 수 있어요.
        </p>
      ) : (
        <>
          {product.length > 0 ? (
            <section className={styles.infoCard}>
              <div className={styles.cardTop}>
                <h3 className={styles.infoCardTitle}>제품 정보</h3>
                {!inquiry.photos.length && (
                  <span className={styles.cardTime}>사진 없음</span>
                )}
              </div>
              <FieldList fields={product} photoById={photoById} />
            </section>
          ) : null}

          {otherFields.length > 0 ? (
            <section className={styles.infoCard}>
              <h3 className={styles.infoCardTitle}>접수 정보</h3>
              <FieldList fields={otherFields} photoById={photoById} />
            </section>
          ) : null}
        </>
      )}

      {inquiry.photos.length > 0 ? (
        <section className={styles.customerPhotos} aria-label="고객 사진">
          <h3 className={styles.infoCardTitle}>고객 사진</h3>
          <div className={styles.photoGallery}>
            {inquiry.photos.map((photo) => (
              <OwnerPhoto key={`${photo.id}:${photo.url}`} photo={photo} />
            ))}
          </div>
        </section>
      ) : null}

      {inquiry.customerDescription && (
        <section className={styles.quoteBlock}>
          <h3 className={styles.quoteLabel}>고객 설명</h3>
          <p className={styles.quote}>“{inquiry.customerDescription}”</p>
        </section>
      )}

      {inquiry.visitAddress && !inquiry.reservation && !addressField && (
        <section className={styles.infoCard}>
          <h3 className={styles.infoCardTitle}>방문 주소</h3>
          <p className={styles.fieldValue}>{inquiry.visitAddress}</p>
        </section>
      )}

      {inquiry.reservation ? (
        <section className={styles.infoCard}>
          <h3 className={styles.infoCardTitle}>방문 예약</h3>
          <dl className={styles.fieldList}>
            <div className={styles.field}>
              <dt className={styles.fieldLabel}>
                {inquiry.reservation.changeRequest
                  ? "현재 예약"
                  : inquiry.reservation.status === "REQUESTED"
                    ? "요청 시간"
                    : "방문 시간"}
              </dt>
              <dd className={styles.fieldValue}>
                {formatVisitRange(
                  inquiry.reservation.startAt,
                  inquiry.reservation.endAt,
                  now,
                )}
              </dd>
            </div>
            {inquiry.reservation.changeRequest ? (
              <div className={styles.field}>
                <dt className={styles.fieldLabel}>고객 요청</dt>
                <dd className={`${styles.fieldValue} ${styles.unconfirmed}`}>
                  {inquiry.reservation.changeRequest.requestedLabel}
                </dd>
              </div>
            ) : null}
            {addressField ? (
              <SummaryRow field={addressField} photoById={photoById} />
            ) : (
              <div className={styles.field}>
                <dt className={styles.fieldLabel}>주소</dt>
                <dd className={styles.fieldValue}>{address}</dd>
              </div>
            )}
          </dl>
          {(inquiry.reservation.changeRequest ||
            (inquiry.reservation.status &&
              inquiry.reservation.status !== "CONFIRMED") ||
            group !== "RESERVED") && (
            <p className={auth.hint}>
              {inquiry.reservation.changeRequest
                ? "변경 시간이 확정되기 전까지 기존 예약은 유지돼요."
                : inquiry.reservation.status === "COMPLETED"
                  ? "작업을 완료했어요."
                  : inquiry.reservation.status === "CANCELED"
                    ? "취소된 예약이에요."
                    : inquiry.reservation.status === "REQUESTED"
                      ? "예약 확정 전이에요."
                      : "예약은 확정됐어요."}
            </p>
          )}
          {inquiry.reservation.id != null && (
            <Link
              className={styles.checkCardAction}
              href={`/owner/visits/${inquiry.reservation.id}`}
            >
              예약 확인
            </Link>
          )}
        </section>
      ) : null}
      <div className={auth.stickyAction}>
        {canBookFromInquiry(inquiry) && (
          <Link
            href={`/owner/schedule?add=visit&inquiryId=${encodeURIComponent(inquiry.id)}`}
            className={`${auth.button} ${auth.primary} ${auth.full} ${styles.plainLink} ${styles.bookAction}`}
          >
            이 문의로 예약 잡기
          </Link>
        )}
        <Link
          href={`/owner/inquiries/${inquiry.id}/edit`}
          className={`${auth.button} ${canBookFromInquiry(inquiry) ? auth.secondary : auth.primary} ${auth.full} ${styles.plainLink}`}
        >
          접수 정보 수정
        </Link>
      </div>
    </>
  );
}

/** 항목 목록. 단순 미확인 항목은 '아직 못 받은 정보' 한 줄로 묶습니다. */
function FieldList({
  fields,
  photoById,
}: {
  fields: SummaryField[];
  photoById: Map<string, InquiryPhoto>;
}) {
  const { rows, missing } = groupMissing(fields);
  const oneReason = missing.reasons.length === 1;
  return (
    <dl className={styles.fieldList}>
      {rows.map((f) => (
        <SummaryRow key={f.key} field={f} photoById={photoById} />
      ))}
      {missing.labels.length > 0 ? (
        <div className={styles.missingField}>
          <dt className={styles.fieldLabel}>아직 못 받은 정보</dt>
          <dd className={styles.missingList}>{missing.labels.join(" · ")}</dd>
          {missing.reasons.map(({ reason, labels }) => (
            <dd key={reason} className={styles.fieldNote}>
              {oneReason ? reason : `${labels.join("·")}: ${reason}`}
            </dd>
          ))}
        </div>
      ) : null}
    </dl>
  );
}

function SummaryRow({
  field,
  photoById,
}: {
  field: SummaryField;
  photoById: Map<string, InquiryPhoto>;
}) {
  const unconfirmed = field.state === "UNCONFIRMED" || field.value === null;
  const interpretation = field.state === "INTERPRETATION";
  const official = field.officialErrorCode;

  return (
    <div className={styles.field}>
      <dt className={styles.fieldLabel}>
        {field.label}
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
