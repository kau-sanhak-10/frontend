"use client";

import Image from "next/image";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api";
import {
  createClientId,
  consultationError,
  fieldSources,
  fieldText,
  ownerHandoffIndex,
  validatePhoto,
  type CustomerMessage,
  type IntakeField,
  type PhotoRequest,
  type SendCustomerInput,
} from "@/lib/customer-consultation";
import base from "./intake.module.css";
import styles from "./consultation.module.css";
import { Progress } from "./intake";

type Attachment = {
  id: string;
  file: File;
  url: string;
  photoId?: number;
  error?: string;
};
export async function preparePhotos(selected: File[], count: number) {
  const added: Attachment[] = [];
  const failures: string[] = [];
  for (const file of selected) {
    const issue = validatePhoto(file, count + added.length);
    if (issue) {
      failures.push(`${file.name}: ${issue}`);
      continue;
    }
    try {
      const bitmap = await createImageBitmap(file);
      bitmap.close();
    } catch {
      failures.push(
        `${file.name}: 사진을 읽지 못했어요. 다른 사진을 선택해 주세요.`,
      );
      continue;
    }
    const id = createClientId();
    const url = URL.createObjectURL(file);
    added.push({ id, file, url });
  }
  return { added, failures };
}

type Props = {
  businessName: string;
  messages: CustomerMessage[];
  fields: IntakeField[];
  photoConsent: boolean;
  photoRequest?: Omit<PhotoRequest, "attempt"> & {
    attempt?: PhotoRequest["attempt"];
    label?: boolean;
  };
  handler?: "AI" | "OWNER" | "WAITING";
  visitPromptId?: string;
  // 보낸 메시지에 덕구 답이 올 때까지 대화 맨 아래에 고민 중 표시
  thinking?: boolean;
  canContinue?: boolean;
  hasReservation?: boolean;
  proposalTime?: string;
  textOnly?: boolean;
  photosEnabled?: boolean;
  liveNotice?: string;
  onSend?: (input: SendCustomerInput) => Promise<void>;
  onUpload?: (file: File) => Promise<{ photoId: number }>;
  onCancelUpload?: (file: File) => Promise<void>;
  onPhotoUnavailable?: (id: number) => void;
  onHandoff?: () => Promise<void>;
  phoneActions?: ReactNode;
  onContinue?: () => void;
  onBack: () => void;
};

// FE-05는 화면과 전송 상태만 맡는다. AI 판단·저장·토큰·재시도 정책은 연결 계층의 책임이다.
export default function CustomerConsultation({
  businessName,
  messages,
  fields,
  photoConsent,
  photoRequest,
  handler = "AI",
  visitPromptId,
  thinking = false,
  canContinue = false,
  hasReservation = false,
  proposalTime,
  textOnly = false,
  photosEnabled = !textOnly,
  liveNotice,
  onSend,
  onUpload,
  onCancelUpload,
  onPhotoUnavailable,
  onHandoff,
  phoneActions,
  onContinue,
  onBack,
}: Props) {
  const [view, setView] = useState<
    "chat" | "photo" | "fields" | "photo-failure"
  >("chat");
  // 사진 화면을 연 사이 상담이 닫히면(종료·예약) 대화와 안내가 보이게 채팅으로 돌린다.
  if (!onSend && (view === "photo" || view === "photo-failure"))
    setView("chat");
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [sentPreviews, setSentPreviews] = useState<
    Record<number, NonNullable<CustomerMessage["photos"]>[number]>
  >({});
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [picking, setPicking] = useState(false);
  const busy = useRef(false);
  const choosing = useRef(false);
  const draftId = useRef<string | null>(null);
  const files = useRef<HTMLInputElement>(null);
  const exitDialog = useRef<HTMLDialogElement>(null);
  const handoffDialog = useRef<HTMLDialogElement>(null);
  const visitDialog = useRef<HTMLDialogElement>(null);
  const [dismissedPrompt, setDismissedPrompt] = useState<string>();
  const [photoNotice, setPhotoNotice] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const urls = useRef(new Set<string>());
  const uploaded = useRef(new Map<string, number>());
  const feed = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLElement>(null);
  const previousView = useRef(view);

  useEffect(() => {
    if (!photoNotice) return;
    const timer = setTimeout(() => setPhotoNotice(0), 3500);
    return () => clearTimeout(timer);
  }, [photoNotice]);

  useEffect(() => {
    const viewport = window.visualViewport;
    function fitViewport() {
      const element = shell.current;
      if (!element) return;
      const top = Math.max(0, element.getBoundingClientRect().top);
      element.style.height = `${Math.max(0, (viewport?.height ?? window.innerHeight) + (viewport?.offsetTop ?? 0) - top)}px`;
    }
    fitViewport();
    viewport?.addEventListener("resize", fitViewport);
    viewport?.addEventListener("scroll", fitViewport);
    window.addEventListener("resize", fitViewport);
    return () => {
      viewport?.removeEventListener("resize", fitViewport);
      viewport?.removeEventListener("scroll", fitViewport);
      window.removeEventListener("resize", fitViewport);
    };
  }, []);

  useEffect(() => {
    const createdUrls = urls.current;
    return () => {
      for (const url of createdUrls) URL.revokeObjectURL(url);
    };
  }, []);
  useEffect(() => {
    if (previousView.current !== view) {
      heading.current?.focus();
      previousView.current = view;
    }
  }, [view]);
  useEffect(() => {
    feed.current?.scrollTo({ top: feed.current.scrollHeight });
  }, [view, messages.length, thinking, handler]);

  async function choosePhotos(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!photoConsent || pending || choosing.current) return;
    choosing.current = true;
    setPicking(true);
    const persistedPhotoCount = new Set([
      ...messages.flatMap(
        (m) => m.photoIds ?? m.photos?.map((p) => p.id) ?? [],
      ),
      ...uploaded.current.values(),
    ]).size;
    try {
      const { added, failures } = await preparePhotos(
        selected,
        persistedPhotoCount +
          attachments.filter((a) => !uploaded.current.has(a.id)).length,
      );
      for (const item of added) urls.current.add(item.url);
      setError(failures.join("\n"));
      if (added.length) {
        setAttachments((current) => [...current, ...added]);
        draftId.current = null;
        setView("chat");
      }
    } finally {
      choosing.current = false;
      setPicking(false);
    }
  }

  async function send() {
    if (
      busy.current ||
      choosing.current ||
      !onSend ||
      (!text.trim() && !attachments.length)
    )
      return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      draftId.current ??= createClientId();
      const photoIds: number[] = [];
      // 성공한 사진은 다시 업로드하지 않는다. 메시지만 실패해도 같은 clientMsgId로 재전송한다.
      for (const attachment of attachments) {
        let photoId = uploaded.current.get(attachment.id);
        if (photoId === undefined) {
          if (!onUpload || !photoConsent)
            throw new Error("Photo upload unavailable");
          try {
            const result = await onUpload(attachment.file);
            if (!Number.isSafeInteger(result.photoId) || result.photoId <= 0)
              throw new Error("Invalid photo response");
            photoId = result.photoId;
            uploaded.current.set(attachment.id, photoId);
            setAttachments((current) =>
              current.map((a) =>
                a.id === attachment.id
                  ? { ...a, photoId, error: undefined }
                  : a,
              ),
            );
          } catch (failure) {
            setAttachments((current) =>
              current.map((a) =>
                a.id === attachment.id
                  ? { ...a, error: "사진 전송 실패 · 다시 보내주세요" }
                  : a,
              ),
            );
            setView("photo-failure");
            throw failure;
          }
        }
        photoIds.push(photoId);
      }
      await onSend({
        clientMsgId: draftId.current,
        content: text.trim(),
        photoIds,
      });
      if (photoIds.length) {
        setSentPreviews((current) => ({
          ...current,
          ...Object.fromEntries(
            photoIds.map((id, index) => [
              id,
              {
                id,
                url: attachments[index].url,
                name: attachments[index].file.name,
              },
            ]),
          ),
        }));
      }
      setText("");
      setAttachments([]);
      draftId.current = null;
      setView("chat");
    } catch (failure) {
      setError(consultationError(failure));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function handoff() {
    if (busy.current || !onHandoff) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      await onHandoff();
    } catch (failure) {
      setError(consultationError(failure));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function discard(ids: string[]) {
    if (busy.current || choosing.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      for (const attachment of attachments.filter((a) => ids.includes(a.id))) {
        await onCancelUpload?.(attachment.file);
        URL.revokeObjectURL(attachment.url);
        urls.current.delete(attachment.url);
        uploaded.current.delete(attachment.id);
        setAttachments((current) =>
          current.filter((a) => a.id !== attachment.id),
        );
        draftId.current = null;
      }
      setView("chat");
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.code === "PHOTO_ALREADY_ATTACHED"
          ? "이미 보낸 사진이에요. 보내기를 다시 눌러 전송 결과를 확인해 주세요."
          : "사진 첨부를 취소하지 못했어요. 잠시 후 다시 눌러 주세요.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  const photoButtonDisabled =
    !onSend || (photoConsent && !onUpload) || pending || picking;
  const attachPhoto = () => {
    if (!photoConsent) setPhotoNotice((count) => count + 1);
    else files.current?.click();
  };
  const unsent = Boolean(text.trim() || attachments.length);
  const sendDisabled = pending || picking || !onSend || !unsent;
  const showPhotoGuidance = Boolean(
    photoRequest &&
    handler === "AI" &&
    photosEnabled &&
    photoConsent &&
    onUpload,
  );
  const labelRequest = photoRequest?.label !== false;
  const visitDisabled = pending || picking || (textOnly && unsent);
  const readyPrompt = visitPromptId && visitPromptId !== dismissedPrompt;
  const showIntake = () => visitDialog.current?.showModal();
  useEffect(() => {
    const dialog = visitDialog.current;
    if (!dialog || !readyPrompt || visitDisabled || view !== "chat") return;
    if (shell.current?.querySelector("dialog[open]")) return;
    dialog.showModal();
  }, [readyPrompt, visitDisabled, view]);
  const goBack = () => {
    if (view === "chat") exitDialog.current?.showModal();
    else setView("chat");
  };
  const canOpenIntake =
    view === "chat" && (!textOnly || (canContinue && onContinue));
  const canHandoff = onSend && onHandoff && handler !== "OWNER";
  const chatTitle = !onSend
    ? "문의 내역"
    : handler === "OWNER"
      ? "사장님과 상담"
      : handler === "WAITING"
        ? "사장님 확인 대기"
        : "덕구와 상담";
  const hasOwnerMessages = messages.some((message) => message.role === "OWNER");
  const handoffAfter = ownerHandoffIndex(messages, handler);
  return (
    <main ref={shell} className={`${base.shell} ${styles.shell}`}>
      <header className={base.header}>
        <button
          type="button"
          className={base.back}
          aria-label="이전 화면"
          disabled={pending || picking}
          onClick={goBack}
        >
          <Image src="/customer/back.svg" width={22} height={22} alt="" />
        </button>
        <h1 ref={heading} tabIndex={-1}>
          {view === "photo-failure"
            ? "사진 전송"
            : view === "photo"
              ? "사진 보완"
              : view === "fields"
                ? "접수 정보 확인"
                : chatTitle}
        </h1>
        {canOpenIntake && (
          <button
            type="button"
            className={base.textButton}
            disabled={visitDisabled}
            aria-haspopup={hasReservation ? undefined : "dialog"}
            onClick={hasReservation ? onContinue : showIntake}
          >
            {hasReservation ? "내 예약" : "접수"}
          </button>
        )}
        {view === "chat" && phoneActions}
      </header>
      <dialog
        ref={exitDialog}
        className={styles.exitDialog}
        aria-labelledby="exit-title"
        aria-describedby="exit-description"
      >
        <h2 id="exit-title">문의를 종료하시겠어요?</h2>
        <p id="exit-description">
          {unsent
            ? "보내지 않은 메시지와 사진은 사라져요."
            : "문의 첫 화면으로 돌아가요."}
        </p>
        <div>
          <button
            type="button"
            className={styles.quiet}
            onClick={() => exitDialog.current?.close()}
          >
            계속 상담하기
          </button>
          <button type="button" className={base.primary} onClick={onBack}>
            예, 나가기
          </button>
        </div>
      </dialog>
      {canHandoff && view === "chat" && (
        <dialog
          ref={handoffDialog}
          className={styles.exitDialog}
          aria-labelledby="handoff-title"
          aria-describedby="handoff-description"
        >
          <h2 id="handoff-title">사장님께 직접 문의하시겠어요?</h2>
          <p id="handoff-description">
            사장님이 작업 중이면 답변이 늦어질 수 있어요.
            {handler === "AI" && (
              <>
                <br />
                덕구와는 지금 바로 상담을 이어갈 수 있어요.
              </>
            )}
          </p>
          <div>
            <button
              type="button"
              className={base.primary}
              onClick={() => handoffDialog.current?.close()}
            >
              {handler === "AI" ? "덕구와 계속하기" : "돌아가기"}
            </button>
            <button
              type="button"
              className={styles.quiet}
              disabled={pending || picking}
              onClick={() => {
                handoffDialog.current?.close();
                void handoff();
              }}
            >
              직접 문의하기
            </button>
          </div>
        </dialog>
      )}
      {canOpenIntake && (
        <dialog
          ref={visitDialog}
          className={styles.exitDialog}
          aria-labelledby="visit-title"
          aria-describedby="visit-description"
          onClose={() => setDismissedPrompt(visitPromptId)}
        >
          <h2 id="visit-title">
            {readyPrompt
              ? "필수 정보가 모두 수집됐어요"
              : "접수 화면으로 넘어갈까요?"}
          </h2>
          <p id="visit-description">
            {readyPrompt
              ? "다음 단계로 넘어갈까요?"
              : "접수 내용과 방문 정보를 확인해요."}
          </p>
          <div>
            <button
              type="button"
              className={styles.quiet}
              onClick={() => visitDialog.current?.close()}
            >
              계속 상담하기
            </button>
            <button
              type="button"
              className={base.primary}
              disabled={visitDisabled}
              onClick={() => {
                visitDialog.current?.close();
                if (textOnly) onContinue?.();
                else setView("fields");
              }}
            >
              접수로 이동
            </button>
          </div>
        </dialog>
      )}
      <input
        ref={files}
        disabled={!photoConsent}
        type="file"
        accept="image/jpeg,image/png"
        multiple
        hidden
        aria-label="사진 파일 선택"
        onChange={choosePhotos}
      />
      {view === "chat" ? (
        <>
          {onSend && (
            <div className={styles.persona} role="status">
              <span className={styles.avatar}>
                {handler !== "AI" ? (
                  <Image
                    src="/owner/common/shop-active.svg"
                    width={23}
                    height={23}
                    alt=""
                  />
                ) : (
                  <Image
                    src="/customer/deokgu.png"
                    width={27}
                    height={34}
                    alt=""
                  />
                )}
              </span>
              <div>
                <strong>
                  {handler === "OWNER"
                    ? "사장님과 직접 상담 중"
                    : handler === "WAITING"
                      ? "사장님 답변 대기 중"
                      : "덕구"}
                </strong>
                <p className={styles.caption}>
                  {businessName}
                  {handler === "AI" && " AI 접수 도우미"}
                </p>
              </div>
              {canHandoff && (
                <button
                  type="button"
                  className={styles.handoffButton}
                  disabled={pending || picking}
                  aria-haspopup="dialog"
                  onClick={() => handoffDialog.current?.showModal()}
                >
                  직접 문의
                </button>
              )}
            </div>
          )}
          {proposalTime && hasReservation && (
            <button
              type="button"
              className={base.callout}
              disabled={visitDisabled}
              onClick={onContinue}
            >
              사장님이 제안한 시간 · {proposalTime} 확인
            </button>
          )}
          <div ref={feed} className={styles.feed}>
            <div
              role="log"
              aria-label="상담 대화"
              aria-live="polite"
              aria-relevant="additions"
              className={styles.messages}
            >
              {messages.map((message, index) => {
                const showSender =
                  (message.role === "OWNER" ||
                    (message.role === "AI" &&
                      (hasOwnerMessages || handler === "OWNER"))) &&
                  messages[index - 1]?.role !== message.role;
                const previews = message.photos?.length
                  ? message.photos
                  : (message.photoIds ?? []).flatMap((id) =>
                      sentPreviews[id] ? [sentPreviews[id]] : [],
                    );
                const unknownPhotos = (message.photoIds ?? []).filter(
                  (id) => !previews.some((photo) => photo.id === id),
                ).length;
                return (
                  <Fragment key={message.id}>
                    <div
                      className={
                        message.role === "CUSTOMER"
                          ? styles.customer
                          : styles.assistant
                      }
                    >
                      <span
                        className={showSender ? styles.sender : styles.srOnly}
                      >
                        {message.role === "CUSTOMER"
                          ? "고객"
                          : message.role === "OWNER"
                            ? "사장님"
                            : message.role === "SYSTEM"
                              ? "안내"
                              : "덕구"}
                      </span>
                      {message.content && (
                        <p className={styles.bubble}>{message.content}</p>
                      )}
                      {unknownPhotos > 0 && (
                        <div className={styles.sentPhoto}>
                          <div className={styles.photoCaption}>
                            <strong>사진 {unknownPhotos}장</strong>
                            <span>전송 완료</span>
                          </div>
                        </div>
                      )}
                      {previews.map((photo) => (
                        <figure key={photo.id} className={styles.sentPhoto}>
                          {/* eslint-disable-next-line @next/next/no-img-element -- 사용자 사진·짧은 유효기간 URL은 최적화 캐시에 저장하지 않는다. */}
                          <img
                            src={photo.url}
                            alt={`보낸 사진: ${photo.name}`}
                            width={86}
                            height={72}
                            referrerPolicy="no-referrer"
                            onError={() => onPhotoUnavailable?.(photo.id)}
                          />
                          <figcaption className={styles.photoCaption}>
                            <strong>사진 1장</strong>
                            <span>전송 완료</span>
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                    {index === handoffAfter && (
                      <div role="note" className={styles.handoffDivider}>
                        <span className={styles.handoffLine} aria-hidden="true">
                          <Image
                            src="/owner/common/shop-active.svg"
                            width={16}
                            height={16}
                            alt=""
                          />
                        </span>
                        <strong>덕구 상담이 끝났어요</strong>
                        <span>
                          {handler === "OWNER"
                            ? "이제 사장님이 직접 답변해요."
                            : "사장님이 내용을 확인하면 여기서 답변을 볼 수 있어요."}
                        </span>
                      </div>
                    )}
                  </Fragment>
                );
              })}
            </div>
            {liveNotice && (
              <p role="status" className={styles.notice}>
                {liveNotice}
              </p>
            )}
            {thinking && handler === "AI" && !liveNotice && (
              <div className={styles.assistant} role="status">
                <p className={`${styles.bubble} ${styles.thinking}`}>
                  덕구가 맞는 답변을 고민하고 있어요!
                </p>
              </div>
            )}
            {pending && (
              <p role="status" className={styles.caption}>
                전송 중이에요…
              </p>
            )}
            {showPhotoGuidance && (
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={pending || picking}
                  onClick={() => setView("photo")}
                >
                  {labelRequest ? "모델명 사진 추가" : "사진 추가"}
                </button>
                <details className={styles.more}>
                  <summary>다른 방법 보기</summary>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className={styles.secondary}
                      disabled={
                        pending ||
                        picking ||
                        (textOnly && (!canContinue || unsent))
                      }
                      onClick={showIntake}
                    >
                      사진을 더 찍기 어려워요
                    </button>
                  </div>
                </details>
              </div>
            )}
          </div>
          <footer className={styles.composer}>
            {attachments.length > 0 && (
              <ul className={styles.attachments} aria-label="보낼 사진">
                {attachments.map((a) => (
                  <li key={a.id}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- 기기에만 있는 사진 미리보기 */}
                    <img src={a.url} alt={a.file.name} width={64} height={64} />
                    <div>
                      <span className={styles.fileName}>{a.file.name}</span>
                      <span>
                        {a.error ||
                          (a.photoId
                            ? "업로드 완료 · 메시지 전송 대기"
                            : "전송 대기")}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => discard([a.id])}
                      aria-label={`${a.file.name} 첨부 취소`}
                    >
                      첨부 취소
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
            <div className={styles.photoToast} role="status">
              {photoNotice > 0 &&
                "사진 전송에 동의하지 않았어요. 글로 계속 상담할 수 있어요."}
            </div>
            <form
              className={styles.composeRow}
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              {photosEnabled && (
                <button
                  type="button"
                  className={styles.iconButton}
                  disabled={photoButtonDisabled}
                  aria-label="사진 첨부"
                  onClick={attachPhoto}
                >
                  <Image
                    src="/customer/plus.svg"
                    width={22}
                    height={22}
                    alt=""
                  />
                </button>
              )}
              <textarea
                rows={1}
                aria-label="메시지"
                placeholder={
                  onSend
                    ? "메시지를 입력해 주세요"
                    : hasReservation
                      ? "사장님 연락 대기 중"
                      : "지금은 답장할 수 없어요"
                }
                value={text}
                maxLength={2000}
                disabled={pending || picking || !onSend}
                onChange={(event) => {
                  setText(event.target.value);
                  draftId.current = null;
                }}
              />
              <button
                type="submit"
                className={styles.iconButton}
                aria-label="메시지 보내기"
                disabled={sendDisabled}
              >
                <Image src="/customer/send.svg" width={22} height={22} alt="" />
              </button>
            </form>
          </footer>
        </>
      ) : view === "photo-failure" ? (
        <>
          <section className={`${base.content} ${styles.workflow}`}>
            <div className={styles.workflowHeading}>
              <h2>사진을 보내지 못했어요</h2>
              <p>연결을 확인한 뒤 다시 보내 주세요.</p>
            </div>
            <div className={styles.failureCard} role="alert">
              <p className={styles.failureTag}>사진 전송 실패</p>
              <strong>사진과 메시지는 남아 있어요.</strong>
              <p>
                다시 찍지 않아도 돼요. 사진 없이 설명만으로 계속할 수도 있어요.
              </p>
            </div>
            {error && error !== consultationError(undefined) && (
              <p className={styles.caption}>{error}</p>
            )}
            <button
              type="button"
              className={styles.workflowLink}
              disabled={pending}
              onClick={() => void discard(attachments.map(({ id }) => id))}
            >
              사진 없이 설명으로 계속
            </button>
          </section>
          <footer className={base.footer}>
            <button
              type="button"
              className={base.primary}
              disabled={sendDisabled}
              onClick={send}
            >
              {pending ? "전송 중이에요…" : "사진 다시 보내기"}
            </button>
          </footer>
        </>
      ) : (
        <>
          <section className={`${base.content} ${styles.retake}`}>
            <Progress current={1} />
            {view === "photo" ? (
              <>
                <div>
                  <h2>
                    {labelRequest ? (
                      <>
                        모델명 라벨을
                        <br />
                        가까이 찍어주세요
                      </>
                    ) : (
                      "사진을 더 찍어 주세요"
                    )}
                  </h2>
                  <p className={styles.caption}>
                    {photoRequest?.attempt &&
                      `보완 촬영 ${photoRequest.attempt}/2 · `}
                    {photoRequest?.reason ?? "글자가 모두 보이도록 찍어주세요."}
                  </p>
                </div>
                {labelRequest && (
                  <div className={styles.photoGuide}>
                    <Image
                      src="/customer/label-guide.svg"
                      width={118}
                      height={166}
                      alt="보일러 옆면의 제품 라벨 위치 예시"
                    />
                    <div>
                      <strong>제품 라벨</strong>
                      <div className={styles.labelExample}>
                        <span>모델명</span>
                        <p>글자가 모두 보이게</p>
                      </div>
                      <p className={styles.caption}>
                        라벨 위치는
                        <br />
                        제품마다 달라요.
                      </p>
                    </div>
                  </div>
                )}
                <div className={styles.photoTips}>
                  <h2>촬영할 때</h2>
                  <p className={styles.caption}>
                    {labelRequest
                      ? "라벨 전체가 보이게 · 빛 반사 없이"
                      : "사진 전체가 선명하게 · 빛 반사 없이"}
                  </p>
                </div>
                <div className={styles.retakeAlternative}>
                  <button
                    type="button"
                    className={styles.quiet}
                    onClick={() =>
                      textOnly ? setView("chat") : setView("fields")
                    }
                  >
                    {labelRequest
                      ? "모델명 없이 계속하기"
                      : "사진 없이 계속하기"}
                  </button>
                  <p className={styles.caption}>
                    {labelRequest
                      ? "모델명 없이도 계속할 수 있어요."
                      : "사진 없이도 계속할 수 있어요."}
                    <br />
                    JPG·PNG · 10장까지 · 장당 10MB
                  </p>
                </div>
              </>
            ) : (
              <>
                <h2>접수 내용을 확인해 주세요</h2>
                <FieldList fields={fields} />
                <p className={styles.caption}>
                  모델명 등 참고정보가 미확인이어도 계속할 수 있어요. 방문
                  준비에 꼭 필요한 정보는 추가로 확인해요.
                </p>
                <button
                  type="button"
                  className={styles.quiet}
                  onClick={() => setView("chat")}
                >
                  사진·증상 수정
                </button>
              </>
            )}
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
          </section>
          <footer className={base.footer}>
            {view === "photo" ? (
              <button
                type="button"
                className={base.primary}
                disabled={photoButtonDisabled}
                onClick={attachPhoto}
              >
                다시 찍거나 사진 선택
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={base.primary}
                  disabled={
                    pending || picking || unsent || !canContinue || !onContinue
                  }
                  onClick={onContinue}
                >
                  방문정보 입력
                </button>
                {unsent && (
                  <p className={styles.caption}>
                    보낼 내용이 남아 있어요. 메시지를 보내거나 첨부를 취소한 뒤
                    계속해 주세요.
                  </p>
                )}
                {!canContinue && (
                  <p className={styles.caption}>
                    필요한 상담을 마친 뒤 다음 단계로 안내해 드려요.
                  </p>
                )}
              </>
            )}
          </footer>
        </>
      )}
    </main>
  );
}

export function FieldList({ fields }: { fields: IntakeField[] }) {
  return (
    <dl className={styles.fields}>
      {fields.map((field) => (
        <div key={field.key}>
          <dt>{field.label}</dt>
          <dd>
            <span
              className={
                field.status === "CONFIRMED" && field.value
                  ? undefined
                  : styles.unconfirmed
              }
            >
              {fieldText(field)}
            </span>
            {field.source && <small>{fieldSources[field.source]}</small>}
            {field.reason && <p>{field.reason}</p>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
