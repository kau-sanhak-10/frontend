"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import {
  confirmCustomerVisit,
  getAvailableVisits,
  getCustomerReservation,
} from "@/lib/customer-booking-api";
import {
  getCustomerVisitInfo,
  requestCustomerHandoff,
  saveCustomerVisitInfo,
  searchCustomerAddresses,
  sendCustomerMessage,
  visitSaveError,
  type CustomerAddress,
} from "@/lib/customer-api";
import {
  VisitInputError,
  type IntakeBusiness,
  type VisitInfo,
} from "@/lib/customer-intake";
import CustomerIntake from "../intake";
import CustomerBooking from "../booking";
import CustomerVerificationForm from "../customer-verification-form";
import CustomerInquiryReview, { type ReviewAttachments } from "./demo-visit";
import ReservationDetails from "./reservation-details";
import styles from "../intake.module.css";

export type VisitDraft = {
  visit: VisitInfo;
  source: string;
  addressMatch?: CustomerAddress | null;
};

export default function CustomerVisit({
  business,
  inquiryId,
  inquiryToken,
  draft: initialDraft,
  attachments,
  onBack,
  bookingEnabled,
  initialReservationId,
  onBooked,
  ownerMessage,
  proposalTime,
}: {
  business: IntakeBusiness;
  inquiryId: number;
  inquiryToken: string;
  draft: VisitDraft | null;
  attachments?: ReviewAttachments;
  onBack: (draft: VisitDraft | null) => void;
  bookingEnabled: boolean;
  initialReservationId: number | null;
  onBooked: (id: number) => void;
  ownerMessage?: string;
  proposalTime?: string;
}) {
  const [snapshot, setSnapshot] = useState<Awaited<
    ReturnType<typeof getCustomerVisitInfo>
  > | null>(null);
  const [draft, setDraft] = useState(initialDraft);
  const [addressMatch, setAddressMatch] = useState(
    initialDraft?.addressMatch ?? null,
  );
  const [editing, setEditing] = useState<boolean | null>(null);
  const [showBooking, setShowBooking] = useState(false);
  // 사장님 확인 대기 중에는 빈 시간 대신 희망 시간만 전달합니다.
  const [requestOnly, setRequestOnly] = useState(false);
  // 방문정보 화면은 상담 중 클라이언트에서만 열리므로 처음 값에서 바로 읽습니다.
  const [sentRequest, setSentRequest] = useState(() =>
    readSentRequest(inquiryId),
  );
  const [manageId, setManageId] = useState(initialReservationId);
  const [detail, setDetail] = useState<Awaited<
    ReturnType<typeof getCustomerReservation>
  > | null>(null);
  const [manageError, setManageError] = useState("");
  const [manageBusy, setManageBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [formKey, setFormKey] = useState(0);
  const request = useRef<AbortController | null>(null);
  const readBookingPhone = useCallback(
    async (signal: AbortSignal) =>
      (await getCustomerVisitInfo(inquiryId, inquiryToken, signal)).visit.phone,
    [inquiryId, inquiryToken],
  );
  const loadBooking = useCallback(
    (from: string, signal: AbortSignal) =>
      getAvailableVisits(inquiryId, inquiryToken, from, signal),
    [inquiryId, inquiryToken],
  );
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!manageId) return;
    const controller = new AbortController();
    void getCustomerReservation(
      manageId,
      inquiryToken,
      AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
    ).then(
      (result) => {
        if (!controller.signal.aborted) setDetail(result);
      },
      () => {
        if (!controller.signal.aborted)
          setManageError(
            "예약 내용을 불러오지 못했어요. 이전 화면에서 다시 확인해 주세요.",
          );
      },
    );
    return () => controller.abort();
  }, [inquiryToken, manageId]);
  useEffect(() => {
    if (manageId) return;
    const controller = new AbortController();
    void getCustomerVisitInfo(inquiryId, inquiryToken, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setSnapshot(data);
          setLoadError(false);
        }
      },
      () => {
        if (!controller.signal.aborted) setLoadError(true);
      },
    );
    return () => controller.abort();
  }, [inquiryId, inquiryToken, attempt, initialDraft, manageId]);

  const hasVisit = Boolean(
    snapshot?.visit.name && snapshot.visit.phone && snapshot.visit.address,
  );

  if (!manageId && (editing ?? !hasVisit) && snapshot) {
    // 채팅도 문의 버전을 올린다. 실제 방문정보와 좌표가 바뀐 경우에만 덮어쓰기를 막는다.
    const source = JSON.stringify([snapshot.visit, snapshot.coordinates]);
    const conflict = draft && draft.source !== source;
    return (
      <CustomerIntake
        key={formKey}
        onReloadVisit={
          conflict
            ? () => {
                setDraft(null);
                setAddressMatch(null);
                setFormKey((v) => v + 1);
              }
            : undefined
        }
        business={business}
        initialStep="visit"
        initialVisit={draft?.visit ?? snapshot.visit}
        onSearchAddresses={(query, signal) =>
          searchCustomerAddresses(inquiryId, inquiryToken, query, signal)
        }
        onSelectAddress={setAddressMatch}
        onBackToChat={(value) => {
          const nextDraft = {
            visit: value,
            source: draft?.source ?? source,
            addressMatch,
          };
          if (!hasVisit) onBack(nextDraft);
          else {
            setDraft(nextDraft);
            setEditing(false);
          }
        }}
        onSaveVisit={async (value) => {
          setDraft({
            visit: value,
            source: draft?.source ?? source,
            addressMatch,
          });
          if (conflict)
            throw new VisitInputError(
              "다른 곳에서 방문 정보가 변경됐어요. 저장된 정보를 불러오면 지금 입력한 내용이 바뀌어요.",
            );
          const coordinates =
            addressMatch?.address === value.address.trim()
              ? { lat: addressMatch.lat, lng: addressMatch.lng }
              : value.address.trim() === snapshot.visit.address.trim()
                ? snapshot.coordinates
                : null;
          if (!coordinates)
            throw new VisitInputError(
              "주소 검색 결과가 있어야 방문정보를 저장할 수 있어요. 입력은 남겨 뒀어요.",
              { address: "주소 검색 결과에서 방문 주소를 선택해 주세요." },
            );
          const controller = new AbortController();
          request.current = controller;
          try {
            const version = await saveCustomerVisitInfo(
              inquiryId,
              inquiryToken,
              snapshot.version,
              value,
              coordinates,
              controller.signal,
            );
            if (controller.signal.aborted) return;
            setSnapshot({
              ...snapshot,
              version,
              visit: value,
              coordinates,
              phoneVerified:
                snapshot.phoneVerified &&
                snapshot.visit.phone.replace(/\D/g, "") ===
                  value.phone.replace(/\D/g, ""),
            });
            setDraft(null);
            setAddressMatch(null);
            setAttempt((v) => v + 1);
            setEditing(false);
          } catch (error) {
            if (
              error instanceof ApiError &&
              error.code === "INQUIRY_VERSION_CONFLICT"
            ) {
              try {
                const latest = await getCustomerVisitInfo(
                  inquiryId,
                  inquiryToken,
                  controller.signal,
                );
                if (!controller.signal.aborted) {
                  setEditing(true);
                  setSnapshot(latest);
                }
              } catch {
                /* 현재 입력과 기준 버전을 유지한다. 덮어쓰기 재시도는 하지 않는다. */
              }
            }
            throw visitSaveError(error);
          } finally {
            request.current = null;
          }
        }}
      />
    );
  }

  if (manageId && detail)
    return (
      <ReservationDetails
        detail={detail}
        ownerMessage={ownerMessage}
        proposalTime={proposalTime}
        token={inquiryToken}
        businessName={business.name}
        onBack={closeReservation}
        onReview={reviewInquiry}
        onConsultation={() => onBack(draft)}
        onChange={setDetail}
        onBusy={setManageBusy}
        onDone={closeReservation}
        onExpired={() => {
          setDetail(null);
          setManageError(
            "조회 권한을 확인할 수 없어요. 고객 링크에서 다시 인증해 주세요.",
          );
        }}
      />
    );

  if (manageId)
    return (
      <main className={styles.shell}>
        <header className={styles.header}>
          <button
            className={styles.back}
            disabled={manageBusy}
            aria-label="이전"
            onClick={closeReservation}
          >
            <Image src="/customer/back.svg" width={22} height={22} alt="" />
          </button>
          <h1>예약 상세</h1>
        </header>
        <section className={styles.content}>
          {manageError ? (
            <p className={styles.error} role="alert">
              {manageError}
            </p>
          ) : (
            <p role="status">예약을 불러오고 있어요…</p>
          )}
        </section>
      </main>
    );

  if (showBooking && snapshot)
    return (
      <CustomerBooking
        businessName={business.name}
        onBooked={onBooked}
        ownerMessage={ownerMessage}
        proposalTime={proposalTime}
        visitAddress={snapshot.visit.address}
        phoneVerified={snapshot.phoneVerified}
        onBack={() => {
          setShowBooking(false);
          setRequestOnly(false);
          setAttempt((value) => value + 1);
        }}
        requestOnly={requestOnly}
        sentRequest={requestOnly ? sentRequest : null}
        onRequestSent={(value) => {
          setSentRequest(value);
          saveSentRequest(inquiryId, value);
        }}
        onConsultation={() => onBack(draft)}
        onRequestVisitTime={async (date, period, key, signal) => {
          await requestCustomerHandoff(inquiryId, inquiryToken);
          signal.throwIfAborted();
          try {
            await sendCustomerMessage(
              inquiryId,
              inquiryToken,
              {
                clientMsgId: key,
                content: `방문시간 상담 요청: ${date}${period ? ` · ${period}` : ""}`,
                photoIds: [],
              },
              signal,
            );
          } catch {
            signal.throwIfAborted();
            return "handoff-only";
          }
        }}
        onLoad={loadBooking}
        onConfirm={(slot, key, signal, rechecking) =>
          confirmCustomerVisit(
            inquiryId,
            inquiryToken,
            slot,
            key,
            signal,
            rechecking,
          )
        }
        onExisting={(signal, id) =>
          getCustomerReservation(
            id ?? snapshot.reservationId ?? 0,
            inquiryToken,
            signal,
          )
        }
        onManage={setManageId}
        renderVerification={(verified) => (
          <CustomerVerificationForm
            target={{ purpose: "CUSTOMER_VERIFY", inquiryId, inquiryToken }}
            readPhone={readBookingPhone}
            onVerified={verified}
          />
        )}
      />
    );

  function closeReservation() {
    if (initialReservationId) return onBack(draft);
    reviewInquiry();
  }

  function reviewInquiry() {
    setManageId(null);
    setDetail(null);
    setManageError("");
    setShowBooking(false);
    setAttempt((value) => value + 1);
  }

  const waitForOwner =
    bookingEnabled &&
    !snapshot?.reservationId &&
    snapshot?.bookingStage === "owner-review";
  const collecting =
    bookingEnabled &&
    !snapshot?.reservationId &&
    snapshot?.bookingStage === "collecting";
  const canSelectTime =
    bookingEnabled &&
    snapshot?.bookingStage === "candidate" &&
    snapshot.coordinates &&
    snapshot.visit.phone;
  const refresh = () => setAttempt((v) => v + 1);
  const openRequest = () => {
    setRequestOnly(true);
    setShowBooking(true);
  };
  return (
    <CustomerInquiryReview
      inquiryId={inquiryId}
      inquiryToken={inquiryToken}
      demo={false}
      attachments={attachments}
      visit={snapshot?.visit}
      hasReservation={Boolean(snapshot?.reservationId)}
      onFieldsSaved={refresh}
      notices={
        <section
          className={styles.reviewStatus}
          aria-live="polite"
          aria-atomic="true"
        >
          <h2>
            {loadError
              ? "방문정보를 불러오지 못했어요"
              : !snapshot
                ? "접수 내용을 불러오고 있어요"
                : snapshot.reservationId
                  ? "예약 내역이 있어요"
                  : waitForOwner
                    ? "사장님 확인 대기"
                    : collecting
                      ? "접수 내용을 확인 중이에요"
                      : "접수 내용을 확인해 주세요"}
          </h2>
          {snapshot && !loadError && (
            <p>
              {snapshot.reservationId
                ? "방문 일정은 내 예약에서 확인해 주세요."
                : waitForOwner
                  ? sentRequest
                    ? "전달한 희망 시간을 보고 사장님이 방문시간을 확인할 예정이에요."
                    : "사장님이 방문시간을 확인할 예정이에요. 원하는 날짜와 시간대를 미리 전달할 수 있어요."
                  : collecting
                    ? sentRequest
                      ? "희망 시간을 전달했어요. 사장님이 방문시간을 확정하면 문자로 알려드려요."
                      : "상담에서 덕구의 질문에 답해 주세요."
                    : canSelectTime
                      ? "아래 내용이 사장님께 그대로 전달돼요. 내용이 맞으면 원하는 방문시간을 선택해 주세요."
                      : "아래 내용이 사장님께 그대로 전달돼요. 빠진 정보가 있으면 추가해 주세요."}
            </p>
          )}
          {collecting && (
            <button
              type="button"
              className={styles.textButton}
              onClick={openRequest}
            >
              {sentRequest ? "전달한 희망 시간 보기" : "희망 시간만 남기기"}
            </button>
          )}
          {collecting && !sentRequest && (
            <p className={styles.hint}>
              희망 시간을 남기면 덕구 상담이 멈추고 사장님께 연결돼요.
            </p>
          )}
          {(loadError || collecting || waitForOwner) && (
            <button
              type="button"
              className={styles.textButton}
              onClick={refresh}
            >
              {loadError ? "방문정보 다시 불러오기" : "예약 단계 다시 확인"}
            </button>
          )}
        </section>
      }
      onBack={() => onBack(draft)}
      onVisit={snapshot ? () => setEditing(true) : undefined}
      primaryLabel={
        !loadError && waitForOwner
          ? sentRequest
            ? "전달한 희망 시간 보기"
            : "희망 방문시간 전달하기"
          : !loadError && collecting
            ? "상담 이어서 하기"
            : undefined
      }
      onBooking={
        !loadError && waitForOwner
          ? openRequest
          : !loadError &&
              bookingEnabled &&
              snapshot &&
              (snapshot.reservationId || canSelectTime)
            ? () =>
                snapshot.reservationId
                  ? setManageId(snapshot.reservationId)
                  : setShowBooking(true)
            : undefined
      }
    />
  );
}

// 이 기기에서 전달한 희망 시간을 기억합니다. 저장이 막힌 브라우저에서는 기억하지 않습니다.
type SentRequest = { date: string; period: string };
const sentRequestKey = (inquiryId: number) => `ilro:visit-request:${inquiryId}`;

function readSentRequest(inquiryId: number): SentRequest | null {
  try {
    const raw = sessionStorage.getItem(sentRequestKey(inquiryId));
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return value &&
      typeof value === "object" &&
      "date" in value &&
      "period" in value &&
      typeof value.date === "string" &&
      typeof value.period === "string"
      ? { date: value.date, period: value.period }
      : null;
  } catch {
    return null;
  }
}

function saveSentRequest(inquiryId: number, value: SentRequest) {
  try {
    sessionStorage.setItem(sentRequestKey(inquiryId), JSON.stringify(value));
  } catch {
    /* 저장하지 못해도 전달은 끝났으므로 화면만 유지합니다. */
  }
}
