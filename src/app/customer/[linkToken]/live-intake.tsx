"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { getCustomerReservation } from "@/lib/customer-booking-api";
import { formatVisit } from "@/lib/customer-booking";
import {
  createCustomerInquiry,
  createCustomerPhotoUploader,
  getCustomerConsultationState,
  getCustomerIntake,
  getCustomerMessagePhotos,
  getCustomerMessages,
  isIntakeLinkToken,
  requestCustomerHandoff,
  sendCustomerMessage,
} from "@/lib/customer-api";
import {
  createClientId,
  type CustomerMessage,
  type SendCustomerInput,
} from "@/lib/customer-consultation";
import type { IntakeBusiness, IntakeStatus } from "@/lib/customer-intake";
import { activeExpiry, validId } from "@/lib/customer-verification";
import CustomerConsultation from "../consultation";
import CustomerIntake from "../intake";
import CustomerDemoVisit from "./demo-visit";
import CustomerCallback from "./callback";
import CustomerLookup from "./lookup";
import CustomerVisit, { type VisitDraft } from "./visit";

const emptyBusiness: IntakeBusiness = {
  name: "업체 문의",
  phone: "",
  guidance: "",
  termsVersion: "",
  workTypes: [],
};
const BOOKED_NOTICE =
  "예약이 확정됐어요. 사장님이 채팅을 시작하면 여기서 답장할 수 있어요.";
type Inquiry = Awaited<ReturnType<typeof createCustomerInquiry>> & {
  photoConsent: boolean;
};

function linkStatus(error: unknown): IntakeStatus {
  if (!(error instanceof ApiError)) return "error";
  if (error.code === "INTAKE_LINK_INVALID") return "invalid";
  if (error.code === "INTAKE_PAUSED") return "paused";
  if (error.code === "OWNER_UNAVAILABLE") return "unavailable";
  return "error";
}

// 같은 탭 새로고침 때만 문의를 이어가도록 sessionStorage에 보관합니다. (탭을 닫으면 사라짐)
// 탭을 닫거나 다른 기기에서 열면 기존처럼 문자 인증(FE-20)으로 복구합니다.
const inquiryKey = (linkToken: string) => `ilro.customer.inquiry.${linkToken}`;

function loadInquiry(linkToken: string): Inquiry | null {
  try {
    const raw = window.sessionStorage.getItem(inquiryKey(linkToken));
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Inquiry> | null;
    if (
      v &&
      validId(v.inquiryId) &&
      typeof v.inquiryToken === "string" &&
      /^inq_[A-Za-z0-9_-]+$/.test(v.inquiryToken) &&
      activeExpiry(v.expiresAt) &&
      typeof v.photoConsent === "boolean"
    )
      return {
        inquiryId: v.inquiryId,
        inquiryToken: v.inquiryToken,
        expiresAt: v.expiresAt,
        photoConsent: v.photoConsent,
      };
    window.sessionStorage.removeItem(inquiryKey(linkToken));
  } catch {
    // 저장소를 쓸 수 없거나 값이 깨졌으면 복구하지 않고 처음부터 시작합니다.
  }
  return null;
}

function saveInquiry(linkToken: string, value: Inquiry | null) {
  try {
    if (value)
      window.sessionStorage.setItem(
        inquiryKey(linkToken),
        JSON.stringify(value),
      );
    else window.sessionStorage.removeItem(inquiryKey(linkToken));
  } catch {
    // 저장하지 못해도 현재 화면은 계속 진행합니다.
  }
}

export default function CustomerLiveIntake({
  linkToken,
  testMode,
  photoDemo,
  photoCancel,
  bookingEnabled,
  recoveryEnabled,
}: {
  linkToken: string;
  testMode: "demo" | "booking" | null;
  photoDemo: boolean;
  photoCancel: boolean;
  bookingEnabled: boolean;
  recoveryEnabled: boolean;
}) {
  const allowDevLink = testMode !== null;
  const visitDemo = testMode === "demo";
  const validLink = isIntakeLinkToken(linkToken, allowDevLink);
  const [status, setStatus] = useState<IntakeStatus>(
    validLink ? "loading" : "invalid",
  );
  const [business, setBusiness] = useState(emptyBusiness);
  const [attempt, setAttempt] = useState(0);
  const [inquiry, setInquiry] = useState<Inquiry | null>(null);
  const [showLookup, setShowLookup] = useState(false);
  const startKey = useRef<string | null>(null);

  function keepInquiry(value: Inquiry | null) {
    saveInquiry(linkToken, value);
    setInquiry(value);
  }

  useEffect(() => {
    if (!validLink) return;
    const controller = new AbortController();
    void getCustomerIntake(linkToken, controller.signal, allowDevLink)
      .then(({ business, available }) => {
        if (controller.signal.aborted) return;
        setBusiness(business);
        setStatus(available ? "ready" : "paused");
        // 업체 정보를 받은 뒤 복구해야 상담 화면에 업체 이름이 바로 보입니다.
        const saved = loadInquiry(linkToken);
        if (saved) setInquiry(saved);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setStatus(linkStatus(error));
      });
    return () => controller.abort();
  }, [linkToken, attempt, validLink, allowDevLink]);

  if (inquiry)
    return (
      <LiveConsultation
        key={inquiry.inquiryToken}
        onExit={() => keepInquiry(null)}
        business={business}
        inquiry={inquiry}
        visitDemo={visitDemo}
        photoDemo={photoDemo}
        photoCancel={photoCancel}
        bookingEnabled={bookingEnabled}
      />
    );
  if (showLookup)
    return (
      <CustomerLookup
        linkToken={linkToken}
        allowDevLink={testMode === "booking"}
        businessName={business.name}
        bookingEnabled={bookingEnabled}
        recoveryEnabled={recoveryEnabled}
        onRestore={(value) => {
          setShowLookup(false);
          keepInquiry(value);
        }}
        onBack={() => setShowLookup(false)}
      />
    );
  return (
    <CustomerIntake
      business={business}
      status={status}
      textOnly={visitDemo}
      visitDemo={visitDemo}
      photosEnabled={photoDemo}
      onLookup={
        validLink &&
        (status === "ready" || status === "paused") &&
        (bookingEnabled || recoveryEnabled)
          ? () => setShowLookup(true)
          : undefined
      }
      onRetry={() => {
        setStatus("loading");
        setAttempt((value) => value + 1);
      }}
      onStart={async ({ consents }) => {
        startKey.current ??= createClientId();
        try {
          const created = await createCustomerInquiry(
            linkToken,
            consents,
            undefined,
            startKey.current,
          );
          startKey.current = null;
          keepInquiry({
            ...created,
            photoConsent: photoDemo && consents.some((c) => c.type === "PHOTO"),
          });
        } catch (error) {
          if (
            error instanceof ApiError &&
            [
              "IDEMPOTENCY_KEY_REUSED",
              "INQUIRY_START_RETRY_UNAVAILABLE",
            ].includes(error.code)
          )
            startKey.current = null;
          const status = linkStatus(error);
          if (status !== "error") setStatus(status);
          throw error;
        }
      }}
    />
  );
}

function LiveConsultation({
  business,
  inquiry,
  onExit,
  visitDemo,
  photoDemo,
  photoCancel,
  bookingEnabled,
}: {
  business: IntakeBusiness;
  inquiry: Inquiry;
  onExit: () => void;
  visitDemo: boolean;
  photoDemo: boolean;
  photoCancel: boolean;
  bookingEnabled: boolean;
}) {
  const { inquiryId, inquiryToken, expiresAt, photoConsent } = inquiry;
  const [photoUploader] = useState(() =>
    createCustomerPhotoUploader(inquiryId, inquiryToken),
  );
  const [history, setMessages] = useState<CustomerMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  // 접수에서 추가한 사진은 덕구의 질문/답변 순서를 바꾸지 않는다.
  const messages = history.filter((message) => !message.ownerOnly);
  const [loadFailed, setLoadFailed] = useState(false);
  const [ended, setEnded] = useState(false);
  // 예약까지 마치고 덕구가 응대 중인 상담 - 대화는 그대로 보여 주되 더 이어 가지 않는다.
  const [booked, setBooked] = useState(false);
  const detailRevision = useRef(0);
  const closed = ended || booked;
  const [showVisit, setShowVisit] = useState(false);
  const [reservationId, setReservationId] = useState<number | null>(null);
  const [proposal, setProposal] = useState<{ id: number; time: string } | null>(
    null,
  );
  const proposalTime =
    proposal?.id === reservationId ? proposal?.time : undefined;
  // 제안은 안내만 한다. 수락할 때는 상세 화면에서 서버의 최신 시간과 버전을 다시 읽는다.
  useEffect(() => {
    if (!bookingEnabled || ended || !reservationId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function check(id: number) {
      if (!document.hidden) {
        try {
          const detail = await getCustomerReservation(
            id,
            inquiryToken,
            AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
          );
          if (controller.signal.aborted) return;
          const change = detail.activeChange;
          const time =
            detail.status === "CONFIRMED" &&
            change?.status === "PROPOSED" &&
            change.proposed?.startAt;
          setProposal(time ? { id, time: formatVisit(time) } : null);
          if (detail.status !== "CONFIRMED") return;
        } catch {
          // 예약 조회가 잠시 끊겨도 채팅은 계속한다.
          if (controller.signal.aborted) return;
          setProposal(null);
        }
      }
      timer = setTimeout(() => void check(id), 5000);
    }
    void check(reservationId);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [bookingEnabled, ended, inquiryToken, reservationId]);
  const [visitDraft, setVisitDraft] = useState<VisitDraft | null>(null);
  const [ownerRequested, setOwnerRequested] = useState(false);
  const [callbackRequested, setCallbackRequested] = useState(false);
  const [waitingAfter, setWaitingAfter] = useState<number | null>(null);
  const [slowAfter, setSlowAfter] = useState<number | null>(null);
  const [consultationState, setConsultationState] = useState<{
    key: string;
    value: Awaited<ReturnType<typeof getCustomerConsultationState>>;
  }>();
  const [messagePhotos, setMessagePhotos] = useState<
    NonNullable<CustomerMessage["photos"]>
  >([]);
  const [photoRetry, setPhotoRetry] = useState(0);
  const renewedPhotoBatch = useRef("");
  const photoIdsKey =
    photoDemo && photoConsent
      ? [...new Set(history.flatMap((message) => message.photoIds ?? []))]
          .slice(0, 10)
          .join(",")
      : "";
  const lastReply = messages.findLast(
    (message) => message.role === "AI" || message.role === "OWNER",
  );
  const lastCustomerMessage = messages.findLast(
    (message) => message.role === "CUSTOMER",
  );
  const photoTurn =
    photoDemo && photoConsent && !!lastCustomerMessage?.photoIds?.length;
  const guidanceId =
    lastReply?.role === "AI" && messages.at(-1) === lastReply
      ? lastReply.id
      : "";
  const detailKey =
    waitingAfter === null ? (messages.at(-1)?.id ?? "") : (lastReply?.id ?? "");
  const currentDetail =
    consultationState?.key === detailKey ? consultationState.value : undefined;
  const byOwner = consultationState?.value.handlerMode === "OWNER";
  const needsOwnerReview =
    !byOwner && (ownerRequested || consultationState?.value.waitingForOwner);
  // 이번 상담에서 보낸 메시지에 대한 새 답변만 접수 전환을 제안한다.
  const [visitedAfter, setVisitedAfter] = useState<number | null>(null);
  const suggestVisit =
    !closed &&
    !photoTurn &&
    waitingAfter !== null &&
    visitedAfter !== waitingAfter &&
    Number(guidanceId) > waitingAfter &&
    !byOwner &&
    !needsOwnerReview &&
    currentDetail?.readyForVisit === true;
  const waitingForReply =
    waitingAfter !== null &&
    !closed &&
    !byOwner &&
    !needsOwnerReview &&
    !messages.some(
      (message) =>
        (message.role === "AI" || message.role === "OWNER") &&
        Number(message.id) > waitingAfter,
    );

  // 메시지가 없어도 사장님이 직접 응대를 시작하거나 덕구에게 다시 맡길 수 있다.
  useEffect(() => {
    if (showVisit || ended) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refreshDetail() {
      if (!document.hidden) {
        try {
          const revision = detailRevision.current;
          const value = await getCustomerConsultationState(
            inquiryId,
            inquiryToken,
            AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
          );
          if (controller.signal.aborted) return;
          if (revision === detailRevision.current) {
            setConsultationState({ key: detailKey, value });
            setBooked(value.booked);
            setReservationId(value.reservationId);
            setOwnerRequested(value.handoffType !== null);
            setCallbackRequested(value.handoffType === "CALLBACK");
            if (value.handlerMode === "OWNER" || value.waitingForOwner)
              setWaitingAfter(null);
          }
        } catch {
          // 일시적인 조회 실패로 응대자를 바꾸거나 메시지 수신을 막지 않는다.
        }
      }
      if (!controller.signal.aborted) timer = setTimeout(refreshDetail, 4000);
    }
    void refreshDetail();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [
    detailKey,
    ended,
    inquiryId,
    inquiryToken,
    showVisit,
    ownerRequested,
    callbackRequested,
  ]);

  useEffect(() => {
    if (!photoIdsKey || ended) return;
    const controller = new AbortController();
    void getCustomerMessagePhotos(
      inquiryId,
      inquiryToken,
      photoIdsKey.split(",").map(Number),
      AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
    )
      .then((photos) => {
        if (!controller.signal.aborted) setMessagePhotos(photos);
      })
      .catch(() => {
        // Keep the message and photo count; only the optional thumbnail failed.
      });
    return () => controller.abort();
  }, [ended, inquiryId, inquiryToken, photoIdsKey, photoRetry]);

  useEffect(() => {
    if (!waitingForReply || ended) return;
    const timer = setTimeout(() => setSlowAfter(waitingAfter), 12_000);
    return () => clearTimeout(timer);
  }, [ended, waitingAfter, waitingForReply]);

  function addMessages(newMessages: CustomerMessage[]) {
    if (!newMessages.length) return;
    setMessages((current) =>
      Array.from(
        new Map([...current, ...newMessages].map((m) => [m.id, m])).values(),
      ).sort((a, b) => Number(a.id) - Number(b.id)),
    );
  }

  useEffect(() => {
    const controller = new AbortController();
    let cursor = 0;
    let timeout: ReturnType<typeof setTimeout>;
    async function poll() {
      if (controller.signal.aborted) return;
      if (Date.now() >= Date.parse(expiresAt)) {
        setEnded(true);
        return;
      }
      let delay = 4000;
      if (!document.hidden) {
        try {
          const page = await getCustomerMessages(
            inquiryId,
            inquiryToken,
            cursor,
            controller.signal,
          );
          if (controller.signal.aborted) return;
          addMessages(page.messages);
          setLoadingHistory(false);
          cursor = page.cursor;
          setLoadFailed(false);
          if (page.hasMore) delay = 0;
        } catch (error) {
          if (controller.signal.aborted) return;
          if (
            error instanceof ApiError &&
            [401, 403, 404].includes(error.status)
          ) {
            setEnded(true);
            return;
          }
          setLoadFailed(true);
        }
      }
      timeout = setTimeout(poll, delay);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timeout);
    };
  }, [inquiryId, inquiryToken, expiresAt]);

  async function send(input: SendCustomerInput & { ownerOnly?: true }) {
    let sent: Awaited<ReturnType<typeof sendCustomerMessage>>;
    try {
      sent = await sendCustomerMessage(inquiryId, inquiryToken, input);
    } catch (error) {
      if (error instanceof ApiError && error.code === "INQUIRY_BOOKED") {
        // 거절 전에 시작한 조회로 입력창이 다시 열리지 않도록 한다.
        detailRevision.current += 1;
        setBooked(true);
      }
      throw error;
    }
    const { messageId, aiStatus } = sent;
    addMessages([
      {
        id: String(messageId),
        role: "CUSTOMER",
        content: input.content,
        photoIds: input.photoIds,
        ownerOnly: input.ownerOnly,
      },
    ]);
    if (input.ownerOnly) return;
    setWaitingAfter(aiStatus === "PROCESSING" ? messageId : null);
  }

  function refreshPhoto(id: number) {
    setMessagePhotos((current) => current.filter((photo) => photo.id !== id));
    if (renewedPhotoBatch.current !== photoIdsKey) {
      renewedPhotoBatch.current = photoIdsKey;
      setPhotoRetry((current) => current + 1);
    }
  }

  if (showVisit && !ended)
    return visitDemo ? (
      <CustomerDemoVisit
        inquiryId={inquiryId}
        inquiryToken={inquiryToken}
        onBack={() => setShowVisit(false)}
      />
    ) : (
      <CustomerVisit
        business={business}
        initialReservationId={bookingEnabled ? reservationId : null}
        onBooked={(id) => {
          setReservationId(id);
          setBooked(true);
        }}
        ownerMessage={
          messages.at(-1)?.role === "OWNER"
            ? messages.at(-1)?.content
            : undefined
        }
        proposalTime={proposalTime}
        inquiryId={inquiryId}
        inquiryToken={inquiryToken}
        draft={visitDraft}
        attachments={
          photoDemo && photoConsent
            ? {
                photos: messagePhotos,
                count: photoIdsKey ? photoIdsKey.split(",").length : 0,
                uploader: photoUploader,
                onUnavailable: refreshPhoto,
                send: (clientMsgId, photoIds) =>
                  send({ clientMsgId, photoIds, content: "", ownerOnly: true }),
              }
            : undefined
        }
        bookingEnabled={bookingEnabled}
        onBack={(draft) => {
          setProposal(null);
          setVisitDraft(draft);
          setShowVisit(false);
        }}
      />
    );

  const chatMessages: CustomerMessage[] =
    !ended && photoDemo && photoConsent
      ? history.map((message) => ({
          ...message,
          photos: messagePhotos.filter((photo) =>
            message.photoIds?.includes(photo.id),
          ),
        }))
      : messages;
  const offerPhoto =
    !closed &&
    photoDemo &&
    photoConsent &&
    !photoIdsKey &&
    !byOwner &&
    !needsOwnerReview &&
    currentDetail?.askingForInfo &&
    guidanceId &&
    /난방|온수|전원|누수/.test(lastReply?.content ?? "") &&
    messages.filter((m) => m.role === "CUSTOMER").length === 1;
  if (offerPhoto) {
    chatMessages.push({
      id: `photo-note-${lastCustomerMessage?.id}`,
      role: "SYSTEM",
      content:
        "조절기 표시창이나 보일러 라벨 사진이 있으면 +로 함께 보내 주세요. 사진 없이도 괜찮아요.",
    });
  }
  return (
    <CustomerConsultation
      onBack={onExit}
      businessName={business.name}
      messages={chatMessages}
      fields={[]}
      handler={byOwner ? "OWNER" : needsOwnerReview ? "WAITING" : "AI"}
      photoConsent={photoConsent}
      photosEnabled={photoDemo}
      photoRequest={
        !closed &&
        photoDemo &&
        photoConsent &&
        guidanceId &&
        lastReply &&
        currentDetail?.requestsPhoto
          ? {
              reason: lastReply.content,
              label: /모델명|라벨/.test(lastReply.content),
            }
          : undefined
      }
      thinking={waitingForReply}
      visitPromptId={suggestVisit ? guidanceId : undefined}
      onPhotoUnavailable={refreshPhoto}
      textOnly
      canContinue={
        !ended &&
        (!!reservationId ||
          messages.some((message) => message.role === "CUSTOMER"))
      }
      hasReservation={bookingEnabled && !!reservationId}
      proposalTime={proposalTime}
      onContinue={
        !ended
          ? () => {
              setVisitedAfter(waitingAfter);
              setShowVisit(true);
            }
          : undefined
      }
      liveNotice={
        ended
          ? "이 상담에 더 이상 접근할 수 없어요. 업체에 문의해 주세요."
          : booked
            ? BOOKED_NOTICE
            : callbackRequested
              ? "사장님에게 전화 회신을 요청했어요. 이 화면에서 상담을 계속 확인할 수 있어요."
              : ownerRequested && !byOwner
                ? "사장님에게 직접 상담 요청을 전달했어요."
                : needsOwnerReview
                  ? "보낸 내용은 저장됐어요. 사장님이 확인할 예정이에요."
                  : loadFailed
                    ? "새 답변을 불러오지 못했어요. 연결되면 다시 확인할게요."
                    : loadingHistory && !history.length
                      ? "대화를 불러오고 있어요."
                      : waitingForReply && slowAfter === waitingAfter
                        ? photoTurn
                          ? "사진 확인이 늦어지고 있어요. 기다리지 않고 글로 계속 상담하셔도 돼요."
                          : "보낸 내용은 저장됐어요. 아직 답변이 도착하지 않았어요."
                        : undefined
      }
      onSend={closed ? undefined : send}
      phoneActions={
        !ended && !visitDemo ? (
          <CustomerCallback
            inquiryId={inquiryId}
            token={inquiryToken}
            businessPhone={business.phone}
            requested={callbackRequested}
            onSent={() => {
              setWaitingAfter(null);
              setOwnerRequested(true);
              setCallbackRequested(true);
            }}
          />
        ) : undefined
      }
      onHandoff={
        closed || byOwner || ownerRequested
          ? undefined
          : async () => {
              await requestCustomerHandoff(inquiryId, inquiryToken);
              setOwnerRequested(true);
              setWaitingAfter(null);
            }
      }
      onUpload={!closed && photoConsent ? photoUploader.upload : undefined}
      onCancelUpload={
        photoConsent && photoCancel ? photoUploader.cancel : undefined
      }
    />
  );
}
