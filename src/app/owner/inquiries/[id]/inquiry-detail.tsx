"use client";

import type { InquirySource } from "@/lib/owner-inquiries/source";

import { getWorkTypes } from "@/lib/owner-settings-api";
import { updateInquiryFieldsLive } from "@/lib/owner-inquiries/live-api";
import { ownerGuideLines } from "@/lib/owner-inquiries/live-mapper";
import { useLoad } from "../../_components/use-load";
import { Fragment, useCallback, useRef, useState } from "react";
import Image from "next/image";
import { workCategories } from "@/lib/owner-settings";
import { Chevron, InquiryIcon } from "../../_components/inquiry-icon";
import Link from "next/link";
import {
  scheduleReturnHref,
  scheduleVisitHref,
} from "@/lib/owner-schedule-api";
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
          <DetailContent
            inquiry={result.data}
            now={loadedAt}
            token={source.kind === "live" ? source.token : undefined}
            refresh={() => void refresh(true)}
          />
        </PhotoRefreshContext.Provider>
      )}
    </main>
  );
}

function DetailContent({
  inquiry,
  now,
  token,
  refresh,
}: {
  token?: string;
  refresh: () => void;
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
  const panel = useRef<HTMLDialogElement>(null);
  const [page, setPage] = useState<"work" | "time" | "safety" | null>(null);
  function show(next: NonNullable<typeof page>) {
    setPage(next);
    panel.current?.showModal();
  }
  const close = () => panel.current?.close();
  const answer = inquiry.messages.findLast(
    (m) => m.from === "CUSTOMER" && m.text,
  )?.text;
  const work = inquiry.workCategory && workCategories[inquiry.workCategory];
  const book = canBookFromInquiry(inquiry)
    ? `/owner/schedule?add=visit&inquiryId=${encodeURIComponent(inquiry.id)}`
    : undefined;
  const visitLink =
    visit?.id != null
      ? scheduleVisitHref(visit.id, visit.startAt, "inquiry")
      : undefined;
  const evidence = useRef<HTMLDialogElement>(null);
  const [selected, setSelected] = useState<{
    item: SummaryField;
    label: string;
  }>();
  function inspect(item: SummaryField, label: string) {
    setSelected({ item, label });
    evidence.current?.showModal();
  }
  const timeLink =
    !inquiry.closed &&
    visit?.status === "CONFIRMED" &&
    visit.id != null &&
    visit.startAt > now &&
    inquiry.businessId === "live"
      ? `/owner/schedule?change=${visit.id}&receipt=${encodeURIComponent(inquiry.id)}`
      : undefined;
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
          : !work && reason
            ? "덕구가 작업 유형 확인을 요청했어요."
            : visit?.status === "CONFIRMED"
              ? "방문 예약이 확정됐어요."
              : inquiry.status === "AI_INTAKE"
                ? "덕구가 접수 중이에요."
                : work
                  ? "작업 유형을 확인했어요."
                  : "작업 유형을 확인해 주세요.";
  const photoById = new Map(photos.map((p) => [p.id, p]));
  const field = (key: SummaryField["key"]) =>
    summary.find((f) => f.key === key);
  const reading = (key: SummaryField["key"], label: string) => {
    const item = field(key);
    const value =
      item && !item.conflict && item.state !== "UNCONFIRMED" && item.value;
    return (
      <Tool
        className={styles.reading}
        href={item ? undefined : edit}
        onClick={() => item && inspect(item, label)}
      >
        <span>{label}</span>
        {value ? <b>{displayValue(item)}</b> : <Missing />}
      </Tool>
    );
  };
  const edit = `/owner/inquiries/${inquiry.id}/edit`;
  const boilerType = field("boilerType");
  // 사진 옆 기기 정보 순서. 보일러 종류는 가스보일러만 받으므로 값이 있을 때만 보여 줍니다.
  const deviceRows: [SummaryField["key"], string][] = [
    ["manufacturer", "제조사"],
    ["model", "본체 모델"],
    ["controllerModel", "조절기 모델"],
    ["errorCode", "오류코드"],
    ...(boilerType?.value || boilerType?.conflict?.length
      ? ([["boilerType", "종류"]] as [SummaryField["key"], string][])
      : []),
  ];
  const symptom = field("symptom");
  const quote = inquiry.customerDescription || symptom?.value;
  const addressField = field("address");
  const preferred = field("preferredTime");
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
  const safetyText = safe ? "안전 신호 감지" : "신호 없음";
  const showSafety = () => show("safety");

  return (
    <>
      <aside className={styles.checkCard} aria-label="문의 요약">
        <div className={styles.checkCopy}>
          <strong className={styles.checkCardTitle}>{title}</strong>
          {note && note !== title && (
            <span className={styles.checkCardNote}>{note}</span>
          )}
        </div>
        {!safe && !schedule ? (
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
        <Datum
          label="고객 증상"
          onClick={symptom ? () => inspect(symptom, "고객 증상") : undefined}
        >
          <span className={styles.quote}>
            {quote ? "“" + quote + "”" : "미입력"}
          </span>
        </Datum>
        <Datum label="작업 유형" onClick={() => show("work")}>
          {work || "미정"}
          {!work && !inquiry.closed ? <Missing /> : <Chevron />}
        </Datum>
        <Datum label="안전 확인" onClick={showSafety}>
          <span className={safe ? styles.critical : styles.quiet}>
            {safetyText}
          </span>
          <Chevron />
        </Datum>
      </section>
      <section className={styles.receiptBlock}>
        <h2>
          사진 및 기기 정보
          <Link
            className={styles.headerAction}
            aria-label="접수 정보 수정"
            href={edit}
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
          {/* 사진 옆에 기기 정보를 한 줄씩 모아 글자 시작 위치를 맞춥니다. 사진은 줄 높이만큼 세로로 늘어나요. */}
          <div>
            {deviceRows.map(([key, label]) => (
              <Fragment key={key}>{reading(key, label)}</Fragment>
            ))}
          </div>
        </div>
      </section>

      <section className={styles.receiptBlock}>
        <h2>
          고객 및 방문 정보
          {status && (
            <span
              className={
                status === "예약 확정" ? styles.confirmed : styles.quiet
              }
            >
              {status === "예약 확정" && (
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="9" />
                  <path d="m8 12 3 3 5-6" />
                </svg>
              )}
              {status}
            </span>
          )}
        </h2>
        <Datum label="고객명">{inquiry.customerLabel}</Datum>
        <Datum label="연락처">{inquiry.maskedPhone}</Datum>
        <Datum
          label="방문 주소"
          onClick={
            addressField ? () => inspect(addressField, "접수 주소") : undefined
          }
        >
          {address || addressField?.value || "미입력"}
        </Datum>
        <Datum
          label={
            visit?.status === "REQUESTED"
              ? "요청 시간"
              : visit
                ? "방문 시간"
                : "희망 시간"
          }
          href={timeLink}
          onClick={() =>
            preferred ? inspect(preferred, "희망 시간") : show("time")
          }
        >
          {visit
            ? formatVisitRange(visit.startAt, visit.endAt, now)
            : inquiry.requestedTime || preferred?.value || "미정"}
          <Chevron />
        </Datum>
        {visit?.changeRequest && (
          <Datum label="고객 요청">{visit.changeRequest.requestedLabel}</Datum>
        )}
      </section>
      <nav className={styles.tools} aria-label="접수 처리">
        <Tool
          onClick={() => show("work")}
          className={
            !work && !inquiry.closed && !safe && !schedule
              ? styles.emphasis
              : undefined
          }
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5h3a1 1 0 0 1 1 1v15H5V5h4M9 3h6v4H9zM9 14l2 2 4-5" />
          </svg>
          작업 확인
        </Tool>
        <Tool
          href={timeLink}
          onClick={() => show("time")}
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
        ref={evidence}
        className={styles.safetyDialog}
        aria-label="접수 정보 상세"
      >
        {selected && (
          <dl className={styles.fieldList}>
            <SummaryRow
              field={selected.item}
              label={selected.label}
              photoById={photoById}
            />
            {selected.item.key === "errorCode" && field("expectedCause") && (
              <SummaryRow
                field={field("expectedCause")!}
                label="예상 원인"
                photoById={photoById}
              />
            )}
          </dl>
        )}
        <Link href={edit} className={styles.checkCardAction}>
          접수 정보 수정 <Chevron />
        </Link>
        <form method="dialog">
          <button className={`${auth.button} ${auth.secondary} ${auth.full}`}>
            닫기
          </button>
        </form>
      </dialog>
      <dialog
        ref={panel}
        className={styles.panel}
        onClose={() => setPage(null)}
        aria-label={
          page === "safety"
            ? "안전 확인"
            : page === "time"
              ? "시간 변경"
              : "작업 확인"
        }
      >
        {page && (
          <>
            <header className={styles.detailHeader}>
              <button
                type="button"
                aria-label="돌아가기"
                className={auth.backLink}
                onClick={close}
              >
                <Chevron back />
              </button>
              <h2>
                {page === "safety"
                  ? "안전 확인"
                  : page === "time"
                    ? "시간 변경"
                    : "작업 확인"}
              </h2>
            </header>
            <div className={styles.panelBody}>
              <h3>
                {page === "safety"
                  ? "고객이 남긴 내용"
                  : page === "time"
                    ? "방문 시간"
                    : "작업 유형"}
              </h3>
              {quote && <p>“{quote}”</p>}
              {photos.length > 0 && (
                <div className={styles.readings}>
                  <div className={styles.photoGallery}>
                    {photos.map((photo) => (
                      <OwnerPhoto key={photo.url} photo={photo} />
                    ))}
                  </div>
                </div>
              )}
              {page === "safety" ? (
                <>
                  <h3>확인 상태</h3>
                  <p className={safe ? styles.critical : styles.quiet}>
                    {safetyText}
                  </p>
                  {safe && inquiry.note && <p>{inquiry.note}</p>}
                </>
              ) : (
                <>
                  {answer && answer !== quote && (
                    <p className={styles.answer}>고객 답변 · {answer}</p>
                  )}
                </>
              )}
              {page === "work" && book && token && inquiry.hasVisitInfo ? (
                <WorkChoices
                  token={token}
                  inquiry={inquiry}
                  refresh={refresh}
                  close={close}
                />
              ) : (
                <>
                  {page !== "safety" && (
                    <>
                      <Datum label="작업 유형">{work || "미정"}</Datum>
                      <Datum label="방문 시간">
                        {visit
                          ? formatVisitRange(visit.startAt, visit.endAt, now)
                          : inquiry.requestedTime || "미정"}
                      </Datum>
                      {page === "time" && (
                        <p>
                          {inquiry.closed || inquiry.status === "COMPLETED"
                            ? "종료된 문의예요."
                            : visit
                              ? "방문 전인 확정 예약만 변경할 수 있어요."
                              : "아직 확정된 예약이 없어요."}
                        </p>
                      )}
                    </>
                  )}
                  <div className={styles.panelDock}>
                    <button type="button" onClick={close}>
                      닫기
                    </button>
                    {page !== "safety" && (book || visitLink) ? (
                      <Link href={(book ?? visitLink)!}>
                        {book ? "이 문의로 예약 잡기" : "예약 확인"}
                      </Link>
                    ) : (
                      !inquiry.closed && (
                        <Link href={chat}>고객에게 확인하기</Link>
                      )
                    )}
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </dialog>
    </>
  );
}

function WorkChoices({
  inquiry,
  token,
  close,
  refresh,
}: {
  inquiry: InquiryDetail;
  token: string;
  close: () => void;
  refresh: () => void;
}) {
  const [version] = useState(inquiry.version);
  const [choice, setChoice] = useState(inquiry.workCategory);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const { workTypes } = await getWorkTypes(token);
      return { ok: true as const, data: workTypes.filter((w) => w.isActive) };
    } catch {
      return { ok: false as const, code: "LOAD_FAILED" as const };
    }
  }, [token]);
  const { result, reload } = useLoad(load);
  async function save() {
    if (!choice || busy) return;
    setBusy(true);
    const saved = await updateInquiryFieldsLive(token, inquiry.id, {
      version,
      workCategory: choice,
    });
    setBusy(false);
    if (saved.ok || saved.code === "CONFLICT") refresh();
    if (saved.ok) close();
    else
      setError(
        saved.code === "CONFLICT"
          ? "접수 내용이 바뀌었어요. 닫고 다시 확인해 주세요."
          : "저장하지 못했어요. 방문 정보와 예약 상태를 확인해 주세요.",
      );
  }
  return (
    <>
      {!result ? (
        <p>작업 유형을 불러오고 있어요.</p>
      ) : !result.ok ? (
        <button type="button" onClick={() => void reload()}>
          다시 시도
        </button>
      ) : !result.data.length ? (
        <p>등록한 작업 유형이 없어요.</p>
      ) : (
        result.data.map(({ workCategory, durationMinutes }) => (
          <label key={workCategory} className={styles.workChoice}>
            <input
              type="radio"
              name="work"
              checked={choice === workCategory}
              onChange={() => setChoice(workCategory)}
              disabled={busy}
            />
            <span>
              {workCategories[workCategory]}
              <small>예상 {durationMinutes}분</small>
            </span>
          </label>
        ))
      )}
      {error && <p role="alert">{error}</p>}
      <div className={styles.panelDock}>
        <button disabled={busy} onClick={close}>
          취소
        </button>
        <button
          disabled={
            busy ||
            !choice ||
            choice === inquiry.workCategory ||
            !result?.ok ||
            !result.data.some((w) => w.workCategory === choice) ||
            version !== inquiry.version
          }
          onClick={save}
        >
          {busy ? "저장 중…" : "작업 유형 저장"}
        </button>
      </div>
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

function Missing() {
  return (
    <span className={styles.missing}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v6m0 3v.1" />
      </svg>
      확인 필요
    </span>
  );
}

function Datum({
  label,
  href,
  onClick,
  children,
}: {
  label: string;
  href?: string;
  onClick?: () => void;
  children?: React.ReactNode;
}) {
  const row = (
    <>
      <span className={styles.quiet}>{label}</span>
      <span>{children || "미입력"}</span>
    </>
  );
  return onClick || href ? (
    <Tool className={styles.datum} href={href} onClick={() => onClick?.()}>
      {row}
    </Tool>
  ) : (
    <div className={styles.datum}>{row}</div>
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
          ) : field.aiManualGuide ? (
            // 공식 설명이 없을 때만: 덕구가 AI 매뉴얼 표에서 찾은 안내를 '참고'로 보여 줍니다.
            <details className={styles.evidence}>
              <summary>
                덕구 매뉴얼 안내 (참고)
                {field.aiManualGuide.model
                  ? ` · ${field.aiManualGuide.model}`
                  : ""}
              </summary>
              {ownerGuideLines(field.aiManualGuide.text).map((line, index) => (
                <p key={index}>{line}</p>
              ))}
              {field.aiManualGuide.sources ? (
                <p>근거 · {field.aiManualGuide.sources}</p>
              ) : null}
              <p>제조사 공식 설명과 다를 수 있어요. 현장에서 확인해 주세요.</p>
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
