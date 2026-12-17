"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "@/lib/api";
import {
  type createCustomerPhotoUploader,
  customerFieldSpecs,
  getCustomerFields,
  saveCustomerFields,
  type CustomerFieldKey,
} from "@/lib/customer-api";
import {
  demoVisitLocations,
  saveCustomerDemoVisit,
} from "@/lib/customer-visit-demo";
import {
  createClientId,
  fieldSources,
  fieldText,
  type CustomerMessage,
} from "@/lib/customer-consultation";
import type { VisitInfo } from "@/lib/customer-intake";
import styles from "../intake.module.css";
import { FieldList, preparePhotos } from "../consultation";

export type ReviewAttachments = {
  photos: NonNullable<CustomerMessage["photos"]>;
  count: number;
  uploader: ReturnType<typeof createCustomerPhotoUploader>;
  onUnavailable: (id: number) => void;
  send: (clientId: string, ids: number[]) => Promise<void>;
};

export default function CustomerInquiryReview({
  inquiryId,
  inquiryToken,
  onBack,
  demo = true,
  onVisit,
  onBooking,
  hasReservation = false,
  onFieldsSaved,
  visit,
  notices,
  primaryLabel,
  attachments,
}: {
  inquiryId: number;
  inquiryToken: string;
  onBack: () => void;
  demo?: boolean;
  onVisit?: () => void;
  onBooking?: () => void;
  hasReservation?: boolean;
  onFieldsSaved?: () => void;
  visit?: VisitInfo;
  notices?: ReactNode;
  /** 아래 큰 버튼 문구를 바꿉니다. */
  primaryLabel?: string;
  attachments?: ReviewAttachments;
}) {
  const { origin, destination } = demoVisitLocations;
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef<AbortController | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "blocked">(
    "idle",
  );
  const [error, setError] = useState("");
  const [fields, setFields] = useState<
    Awaited<ReturnType<typeof getCustomerFields>> | "failed" | null
  >(null);
  const [fieldAttempt, setFieldAttempt] = useState(0);
  const [edit, setEdit] = useState<Partial<
    Record<CustomerFieldKey, string>
  > | null>(null);
  const [fieldSaving, setFieldSaving] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [fieldSaved, setFieldSaved] = useState(false);
  const fieldsReady = fields !== null && fields !== "failed";
  const [pending, setPending] = useState<
    Awaited<ReturnType<typeof preparePhotos>>["added"]
  >([]);
  const picker = useRef<HTMLInputElement>(null);
  const previews = useRef(new Set<string>());
  const photoMessageId = useRef<string | null>(null);
  const [picking, setPicking] = useState(false);
  const busy = state === "saving" || fieldSaving || picking;

  function removePending(id?: string, sent = false) {
    for (const item of pending) {
      if (id && item.id !== id) continue;
      URL.revokeObjectURL(item.url);
      previews.current.delete(item.url);
      if (!sent) void attachments?.uploader.cancel(item.file).catch(() => {});
    }
    photoMessageId.current = null;
    setPending(pending.filter((item) => id && item.id !== id));
  }

  async function choosePhotos(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (busy || !attachments || !selected.length) return;
    setPicking(true);
    try {
      const { added, failures } = await preparePhotos(
        selected,
        attachments.count + pending.length,
      );
      for (const item of added) previews.current.add(item.url);
      if (added.length) {
        setPending([...pending, ...added]);
        photoMessageId.current = null;
      }
      setFieldError(failures.join(" "));
    } finally {
      setPicking(false);
    }
  }

  useEffect(() => {
    heading.current?.focus();
    const urls = previews.current;
    return () => {
      request.current?.abort();
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void getCustomerFields(inquiryId, inquiryToken, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) setFields(result);
      },
      () => {
        if (!controller.signal.aborted) setFields("failed");
      },
    );
    return () => controller.abort();
  }, [inquiryId, inquiryToken, fieldAttempt]);

  function reloadFields() {
    setFields(null);
    setFieldAttempt((attempt) => attempt + 1);
  }

  function currentValue(key: CustomerFieldKey) {
    return fieldsReady
      ? (fields.fields.find((field) => field.key === key)?.value ?? "")
      : "";
  }

  async function saveEdit() {
    if (!edit || !fieldsReady || busy || request.current) return;
    const changes = Object.fromEntries(
      Object.entries(edit).filter(
        ([key, value]) =>
          value.trim() !== currentValue(key as CustomerFieldKey),
      ),
    );
    if (
      (!Object.keys(changes).length && !pending.length) ||
      Object.values(changes).some((v) => !v.trim())
    ) {
      setFieldError(
        "추가하거나 바꿀 내용을 입력해 주세요. 기존 항목은 비울 수 없어요.",
      );
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    let sendingPhotos = false;
    setFieldSaving(true);
    setFieldError("");
    try {
      if (Object.keys(changes).length) {
        const result = await saveCustomerFields(
          inquiryId,
          inquiryToken,
          fields.version,
          changes,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setFields(result);
        onFieldsSaved?.();
      }
      if (pending.length && attachments) {
        sendingPhotos = true;
        const ids: number[] = [];
        for (const { file } of pending) {
          ids.push((await attachments.uploader.upload(file)).photoId);
          if (controller.signal.aborted) return;
        }
        photoMessageId.current ??= createClientId();
        await attachments.send(photoMessageId.current, ids);
        if (controller.signal.aborted) return;
        removePending(undefined, true);
      }
      setEdit(null);
      setFieldSaved(true);
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (sendingPhotos) {
        setFieldError(
          Object.keys(changes).length
            ? "수정한 내용은 반영됐어요. 사진 전달을 확인하지 못했으니 다시 저장해 주세요."
            : "사진 전달을 확인하지 못했어요. 다시 저장해 주세요.",
        );
      } else if (
        failure instanceof ApiError &&
        failure.code === "INQUIRY_VERSION_CONFLICT"
      ) {
        reloadFields();
        setFieldError(
          "접수 정보가 바뀌었어요. 위의 최신 내용을 확인한 뒤 다시 저장해 주세요.",
        );
      } else if (
        failure instanceof ApiError &&
        [401, 403, 404].includes(failure.status)
      ) {
        setFieldError(
          "이 문의를 더 이상 수정할 수 없어요. 입력한 내용은 남겨 뒀어요.",
        );
      } else {
        setFieldError(
          "수정 결과를 확인하지 못했어요. 입력한 내용은 남겨 뒀어요.",
        );
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setFieldSaving(false);
    }
  }

  async function save() {
    if (state !== "idle" || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setState("saving");
    setError("");
    try {
      const result = await saveCustomerDemoVisit(
        inquiryId,
        inquiryToken,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result === "occupied") {
        setState("blocked");
        setError(
          "이미 다른 방문정보가 저장돼 있어요. 시연 정보로 바꾸지 않았어요.",
        );
      } else {
        setState("saved");
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      const status = error instanceof ApiError ? error.status : undefined;
      if (
        error instanceof ApiError &&
        error.code === "INQUIRY_VERSION_CONFLICT"
      ) {
        setState("idle");
        setError(
          "접수 내용이 갱신됐어요. 방문정보를 확인하고 다시 저장해 주세요.",
        );
      } else if (status === 409 || status === 422) {
        setState("blocked");
        setError(
          "이 상태에서는 다시 저장할 수 없어요. 상담으로 돌아가 문의를 확인해 주세요.",
        );
      } else if (status && [401, 403, 404].includes(status)) {
        setState("blocked");
        setError("이 문의에 더 이상 저장할 수 없어요. 상담으로 돌아가 주세요.");
      } else {
        setState("idle");
        setError(
          "저장 결과를 확인하지 못했어요. 연결을 확인하고 다시 시도해 주세요.",
        );
      }
    } finally {
      request.current = null;
    }
  }

  return (
    <main className={styles.shell}>
      {demo && (
        <p className={styles.preview}>
          시연용 접수 · 실제 출장 요청이나 예약이 아니에요.
        </p>
      )}
      <header className={styles.header}>
        <button
          className={styles.back}
          type="button"
          aria-label="상담으로 돌아가기"
          disabled={busy}
          onClick={onBack}
        >
          <Image src="/customer/back.svg" width={22} height={22} alt="" />
        </button>
        <h1 ref={heading} tabIndex={-1}>
          {demo ? "시연용 방문정보" : "접수 내용 확인"}
        </h1>
      </header>
      <section
        className={
          demo ? styles.content : `${styles.content} ${styles.reviewContent}`
        }
        aria-busy={busy}
      >
        {notices}
        <section
          className={demo ? styles.panel : styles.subtlePanel}
          aria-labelledby="intake-summary"
        >
          <div className={styles.sectionHeading}>
            <h2 id="intake-summary">
              {demo ? "정리된 접수 정보" : "보일러·증상"}
            </h2>
            {!edit && fieldsReady && (
              <button
                type="button"
                className={styles.textButton}
                disabled={busy}
                onClick={() => {
                  setFieldSaved(false);
                  setEdit({});
                }}
              >
                {demo ? "접수 정보 수정" : "추가·수정"}
              </button>
            )}
          </div>
          {edit && fieldsReady && !fieldError ? null : fields === null ? (
            <p role="status">접수 정보를 불러오고 있어요.</p>
          ) : fields === "failed" || fields.fields.length === 0 ? (
            <>
              <p role="status">
                {fields === "failed"
                  ? "접수 정보를 불러오지 못했어요. 방문정보는 계속 저장할 수 있어요."
                  : "추가·수정에서 증상이나 보일러 정보를 입력할 수 있어요."}
              </p>
              {(demo || fields === "failed") && (
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={reloadFields}
                >
                  접수 정보 다시 불러오기
                </button>
              )}
            </>
          ) : demo ? (
            <FieldList fields={fields.fields} />
          ) : (
            <dl className={styles.reviewFields}>
              {[
                "symptom",
                "manufacturer",
                "error_code",
                "model",
                "controller_model",
                "boiler_type",
              ].map((key) => {
                const field = fields.fields.find((value) => value.key === key);
                return (
                  field && (
                    <div
                      key={key}
                      className={
                        key === "symptom" ? styles.reviewSymptom : undefined
                      }
                    >
                      <dt>
                        {key === "model" ? "모델명" : field.label}
                        {key !== "symptom" && field.source
                          ? ` · ${fieldSources[field.source]}`
                          : ""}
                      </dt>
                      <dd>{fieldText(field)}</dd>
                    </div>
                  )
                );
              })}
            </dl>
          )}
          {attachments && (edit || attachments.count > 0) && (
            <div className={styles.field}>
              <strong>첨부 사진</strong>
              <div className={styles.reviewPhotos}>
                {attachments.photos.map((photo) => (
                  <Image
                    key={photo.id}
                    src={photo.url}
                    unoptimized
                    width={72}
                    height={72}
                    alt={photo.name}
                    onError={() => attachments.onUnavailable(photo.id)}
                  />
                ))}
                {pending.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    disabled={busy}
                    aria-label={item.file.name + " 첨부 취소"}
                    onClick={() => removePending(item.id)}
                  >
                    <Image
                      src={item.url}
                      unoptimized
                      width={72}
                      height={72}
                      alt={item.file.name}
                    />
                    <span>삭제</span>
                  </button>
                ))}
                {edit && (
                  <>
                    <input
                      ref={picker}
                      type="file"
                      multiple
                      hidden
                      accept="image/jpeg,image/png"
                      aria-label="사장님께 보낼 사진 선택"
                      onChange={choosePhotos}
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => picker.current?.click()}
                      aria-label="사장님께 보낼 사진 추가"
                      aria-describedby="photo-purpose"
                    >
                      <Image
                        src="/customer/plus.svg"
                        width={24}
                        height={24}
                        alt=""
                      />
                    </button>
                  </>
                )}
              </div>
              {attachments.count > attachments.photos.length && (
                <p className={styles.hint}>첨부 사진 {attachments.count}장</p>
              )}
              {edit && (
                <p id="photo-purpose" className={styles.hint}>
                  추가 사진은 AI 분석 없이 사장님께만 전달해요.
                </p>
              )}
            </div>
          )}
          {edit ? (
            <form
              className={`${styles.field} ${styles.intakeEdit}`}
              onSubmit={(event) => {
                event.preventDefault();
                void saveEdit();
              }}
            >
              <p className={styles.hint}>아는 항목만 입력해 주세요.</p>
              {(Object.keys(customerFieldSpecs) as CustomerFieldKey[]).map(
                (key) => (
                  <div key={key} className={styles.field}>
                    <label htmlFor={`edit-${key}`}>
                      {customerFieldSpecs[key].label}
                    </label>
                    <input
                      id={`edit-${key}`}
                      value={edit[key] ?? currentValue(key)}
                      disabled={busy || !fieldsReady}
                      maxLength={customerFieldSpecs[key].maxLength}
                      placeholder={currentValue(key) || "입력 안 함"}
                      onChange={(event) => {
                        setEdit({ ...edit, [key]: event.currentTarget.value });
                      }}
                    />
                  </div>
                ),
              )}
              {fieldError && (
                <p className={styles.error} role="alert">
                  {fieldError}
                </p>
              )}
              <div className={styles.editActions}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    removePending();
                    setEdit(null);
                    setFieldError("");
                  }}
                >
                  취소
                </button>
                <button
                  type="submit"
                  className={styles.primary}
                  disabled={busy || !fieldsReady}
                >
                  {fieldSaving ? "저장 중…" : "저장"}
                </button>
              </div>
            </form>
          ) : null}
          {fieldSaved && <p role="status">수정한 내용을 반영했어요.</p>}
        </section>
        {!demo && (
          <section
            className={styles.subtlePanel}
            aria-labelledby="visit-summary"
          >
            <div className={styles.sectionHeading}>
              <h2 id="visit-summary">방문 정보</h2>
              {onVisit && !edit && (
                <button
                  type="button"
                  className={styles.textButton}
                  disabled={busy || !onVisit}
                  onClick={onVisit}
                >
                  방문 정보 수정
                </button>
              )}
            </div>
            {visit?.name || visit?.phone || visit?.address ? (
              <dl
                className={`${styles.reviewFields} ${styles.visitSummaryFields}`}
              >
                <div>
                  <dt>연락받을 분</dt>
                  <dd>
                    {[
                      visit.name,
                      visit.phone
                        .replace(/\D/g, "")
                        .replace(/^(\d{3})\d+(\d{4})$/, "$1-••••-$2"),
                    ]
                      .filter(Boolean)
                      .join(" · ") || "미입력"}
                  </dd>
                </div>
                <div>
                  <dt>방문 주소</dt>
                  <dd>
                    {[visit.address, visit.addressDetail]
                      .filter(Boolean)
                      .join(" ") || "미입력"}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className={styles.hint}>아직 입력한 방문정보가 없어요.</p>
            )}
          </section>
        )}
        {demo && (
          <>
            <h2>한국항공대학교로 방문 접수</h2>
            <dl className={styles.review}>
              <dt>출발지 예시</dt>
              <dd>
                {origin.name}
                <br />
                {origin.address}
              </dd>
              <dt>저장할 방문지</dt>
              <dd>
                {destination.name}
                <br />
                {destination.address}
              </dd>
            </dl>
            <p className={styles.hint}>
              방문지와 시연용 연락처만 이 문의에 저장해요. 지도 검색과 이동시간
              계산은 하지 않아요.
            </p>
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
            {state === "saved" && (
              <p role="status">문의 #{inquiryId}에 방문정보가 저장됐어요.</p>
            )}
          </>
        )}
      </section>
      {edit === null && (
        <footer className={styles.footer}>
          {!demo && (
            <button
              type="button"
              className={styles.primary}
              disabled={busy}
              onClick={onBooking ?? onBack}
            >
              {primaryLabel
                ? primaryLabel
                : !onBooking
                  ? "상담 계속하기"
                  : hasReservation
                    ? "내 예약"
                    : "방문시간 선택"}
            </button>
          )}
          {demo && (
            <button
              type="button"
              className={styles.primary}
              disabled={busy || state === "blocked"}
              onClick={state === "saved" ? onBack : save}
            >
              {state === "saved"
                ? "상담으로 돌아가기"
                : state === "saving"
                  ? "방문정보 저장 중…"
                  : "한국항공대학교로 저장"}
            </button>
          )}
        </footer>
      )}
    </main>
  );
}
