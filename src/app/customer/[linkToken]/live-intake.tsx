"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import {
  createCustomerInquiry,
  createCustomerPhotoUploader,
  getCustomerConsultationState,
  getCustomerFields,
  getCustomerIntake,
  getCustomerMessagePhotos,
  getCustomerMessages,
  isIntakeLinkToken,
  isWaitingForOwner,
  requestCustomerHandoff,
  sendCustomerMessage,
} from "@/lib/customer-api";
import {
  createClientId,
  type CustomerMessage,
  type SendCustomerInput,
} from "@/lib/customer-consultation";
import type { IntakeBusiness, IntakeStatus } from "@/lib/customer-intake";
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
  // ponytail: 현재 화면에만 문의 토큰을 유지. 새로고침·기기 변경 복구는 FE-20 인증에 연결한다.
  const [inquiry, setInquiry] = useState<Inquiry | null>(null);
  const [showLookup, setShowLookup] = useState(false);
  const startKey = useRef<string | null>(null);

  useEffect(() => {
    if (!validLink) return;
    const controller = new AbortController();
    void getCustomerIntake(linkToken, controller.signal, allowDevLink)
      .then(({ business, available }) => {
        if (controller.signal.aborted) return;
        setBusiness(business);
        setStatus(available ? "ready" : "paused");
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
        onExit={() => setInquiry(null)}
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
          setInquiry(value);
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
          setInquiry({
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
  // 접수에서 추가한 사진은 덕구의 질문/답변 순서를 바꾸지 않는다.
  const messages = history.filter((message) => !message.ownerOnly);
  const [loadFailed, setLoadFailed] = useState(false);
  const [ended, setEnded] = useState(false);
  const [showVisit, setShowVisit] = useState(false);
  const [visitDraft, setVisitDraft] = useState<VisitDraft | null>(null);
  const [ownerRequested, setOwnerRequested] = useState(false);
  const [handoffAcknowledged, setHandoffAcknowledged] = useState(false);
  const [callbackRequested, setCallbackRequested] = useState(false);
  const [ownerWillReview, setOwnerWillReview] = useState(false);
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
  const lastAssistantMessage = messages.findLast(
    (message) => message.role === "AI",
  );
  const lastCustomerMessage = messages.findLast(
    (message) => message.role === "CUSTOMER",
  );
  const photoTurn =
    photoDemo && photoConsent && !!lastCustomerMessage?.photoIds?.length;
  const guidanceId =
    lastAssistantMessage &&
    Number(lastAssistantMessage.id) > Number(lastCustomerMessage?.id ?? 0)
      ? lastAssistantMessage.id
      : "";
  const detailKey =
    ownerRequested || ownerWillReview
      ? `owner-${callbackRequested}`
      : guidanceId ||
        (photoTurn && waitingAfter === null
          ? `photo-${lastCustomerMessage.id}`
          : "");
  const currentDetail =
    consultationState?.key === detailKey ? consultationState.value : undefined;
  const needsOwnerReview = ownerWillReview || currentDetail?.waitingForOwner;
  const intakeComplete =
    !photoTurn &&
    !!currentDetail?.intakeComplete &&
    messages.at(-1)?.id === guidanceId;
  // 접수 완료 요약만 전체 항목을 사용한다. 사진 판독 결과는 해당 사진을 처리한 AI 답변에 있다.
  const reviewKey =
    !ended && intakeComplete && !ownerRequested
      ? lastCustomerMessage?.id
      : undefined;
  const [review, setReview] = useState<{ id: string; lines: string[] }>();
  useEffect(() => {
    if (!reviewKey) return;
    const controller = new AbortController();
    void getCustomerFields(inquiryId, inquiryToken, controller.signal)
      .then(({ fields }) =>
        fields
          .filter(
            (field) =>
              field.value &&
              (field.source === "PHOTO" || field.key === "symptom"),
          )
          .map((field) => `${field.label}: ${field.value}`),
      )
      .catch(() => [])
      .then((lines) => {
        if (!controller.signal.aborted) setReview({ id: reviewKey, lines });
      });
    return () => controller.abort();
  }, [inquiryId, inquiryToken, reviewKey]);
  // 이번 상담에서 보낸 메시지에 대한 새 답변만 접수 전환을 제안한다.
  const [visitedAfter, setVisitedAfter] = useState<number | null>(null);
  const suggestVisit =
    !ended &&
    !photoTurn &&
    waitingAfter !== null &&
    visitedAfter !== waitingAfter &&
    Number(guidanceId) > waitingAfter &&
    !ownerRequested &&
    !needsOwnerReview &&
    currentDetail?.readyForVisit === true;
  const waitingForReply =
    waitingAfter !== null &&
    !ownerWillReview &&
    !messages.some(
      (message) =>
        (message.role === "AI" || message.role === "OWNER") &&
        Number(message.id) > waitingAfter,
    );

  useEffect(() => {
    if (!detailKey || ended) return;
    const controller = new AbortController();
    void getCustomerConsultationState(
      inquiryId,
      inquiryToken,
      AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
    )
      .then((value) => {
        if (!controller.signal.aborted)
          setConsultationState({ key: detailKey, value });
      })
      .catch(() => {
        // The chat remains usable if optional presentation data is unavailable.
      });
    return () => controller.abort();
  }, [detailKey, ended, inquiryId, inquiryToken]);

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

  useEffect(() => {
    if (!waitingForReply || ended || slowAfter !== waitingAfter) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function checkHandoff() {
      try {
        const handedOff = await isWaitingForOwner(
          inquiryId,
          inquiryToken,
          AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        );
        if (controller.signal.aborted) return;
        if (handedOff) {
          setOwnerWillReview(true);
          return;
        }
      } catch {
        // 메시지 조회와 독립적이다. 잠깐 실패해도 대화나 전송은 막지 않는다.
      }
      if (!controller.signal.aborted) timer = setTimeout(checkHandoff, 4000);
    }
    void checkHandoff();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [
    ended,
    inquiryId,
    inquiryToken,
    slowAfter,
    waitingAfter,
    waitingForReply,
  ]);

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
    const { messageId, aiStatus } = await sendCustomerMessage(
      inquiryId,
      inquiryToken,
      input,
    );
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
    if (aiStatus === "PROCESSING") setOwnerWillReview(false);
    else if (needsOwnerReview) {
      setOwnerWillReview(true);
      setHandoffAcknowledged(true);
    }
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
  const forwardedPhoto =
    !ended &&
    photoTurn &&
    !guidanceId &&
    messages.at(-1)?.role === "CUSTOMER" &&
    (ownerRequested || needsOwnerReview || waitingAfter === null);
  const offerPhoto =
    !ended &&
    photoDemo &&
    photoConsent &&
    !photoIdsKey &&
    !ownerRequested &&
    !needsOwnerReview &&
    currentDetail?.askingForInfo &&
    messages.at(-1)?.id === guidanceId &&
    messages.filter((m) => m.role === "CUSTOMER").length === 1;
  if (forwardedPhoto || offerPhoto) {
    chatMessages.push({
      id: `photo-note-${lastCustomerMessage?.id}`,
      role: "SYSTEM",
      content: forwardedPhoto
        ? "보내주신 사진은 사장님께 함께 전달할게요."
        : "조절기 표시창이나 보일러 라벨 사진이 있으면 +로 함께 보내 주세요. 사진 없이도 괜찮아요.",
    });
  }
  return (
    <CustomerConsultation
      onBack={onExit}
      businessName={business.name}
      messages={chatMessages}
      fields={[]}
      handler={ownerRequested || needsOwnerReview ? "OWNER" : "AI"}
      photoConsent={photoConsent}
      photosEnabled={photoDemo}
      photoRequest={
        !ended &&
        photoDemo &&
        photoConsent &&
        lastAssistantMessage &&
        currentDetail?.requestsPhoto
          ? {
              reason: lastAssistantMessage.content,
              label: /모델명|라벨/.test(lastAssistantMessage.content),
            }
          : undefined
      }
      handoffTime={currentDetail?.requestedAt}
      handoffSummary={
        intakeComplete && !ownerRequested
          ? review && review.id === reviewKey
            ? review.lines.join("\n")
            : ""
          : undefined
      }
      handoffAppointmentUnknown={currentDetail?.appointmentUnknown}
      showHandoff={
        !ended && !handoffAcknowledged && (ownerRequested || intakeComplete)
      }
      delayHandoff={waitingAfter !== null && messages.at(-1)?.role === "AI"}
      thinking={waitingForReply}
      visitPromptId={suggestVisit ? guidanceId : undefined}
      onHandoffAcknowledged={() => setHandoffAcknowledged(true)}
      onPhotoUnavailable={refreshPhoto}
      textOnly
      canContinue={
        !ended && messages.some((message) => message.role === "CUSTOMER")
      }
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
          : callbackRequested
            ? "사장님에게 전화 회신을 요청했어요. 이 화면에서 상담을 계속 확인할 수 있어요."
            : ownerRequested
              ? "사장님에게 직접 상담 요청을 전달했어요."
              : needsOwnerReview && !forwardedPhoto
                ? "보낸 내용은 저장됐어요. 사장님이 확인할 예정이에요."
                : loadFailed
                  ? "새 답변을 불러오지 못했어요. 연결되면 다시 확인할게요."
                  : waitingForReply && slowAfter === waitingAfter
                    ? "보낸 내용은 저장됐어요. 아직 답변이 도착하지 않았어요."
                    : undefined
      }
      onSend={ended ? undefined : send}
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
              setHandoffAcknowledged(true);
              setCallbackRequested(true);
            }}
          />
        ) : undefined
      }
      onHandoff={
        ended || needsOwnerReview
          ? undefined
          : async () => {
              await requestCustomerHandoff(inquiryId, inquiryToken);
              setOwnerRequested(true);
              setWaitingAfter(null);
            }
      }
      onUpload={!ended && photoConsent ? photoUploader.upload : undefined}
      onCancelUpload={
        photoConsent && photoCancel ? photoUploader.cancel : undefined
      }
    />
  );
}
