"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import type { CustomerAddress } from "@/lib/customer-api";
import {
  emptyVisitInfo,
  intakeStatusCopy,
  validateVisitInfo,
  visitAccessNoteMaxLength,
  VisitInputError,
  type IntakeBusiness,
  type IntakeStatus,
  type VisitErrors,
  type VisitInfo,
} from "@/lib/customer-intake";
import styles from "./intake.module.css";
import LinkGuide from "./link-guide";

type Step = "entry" | "terms" | "bridge" | "visit" | "review" | "lookup";

type Props = {
  business: IntakeBusiness;
  status?: IntakeStatus;
  initialStep?: "entry" | "visit";
  initialVisit?: VisitInfo;
  onBackToChat?: (input: VisitInfo) => void;
  onStart?: (input: {
    consents: { type: "PRIVACY_REQUIRED" | "PHOTO"; termsVersion: string }[];
  }) => Promise<void>;
  onSaveVisit?: (input: VisitInfo) => Promise<void>;
  onReloadVisit?: () => void;
  onRetry?: () => void;
  onLookup?: () => void;
  textOnly?: boolean;
  photosEnabled?: boolean;
  visitDemo?: boolean;
  preview?: boolean;
  previewFailure?: "start" | "visit" | "address" | "region";
  addressReadOnly?: boolean;
  onSearchAddresses?: (
    query: string,
    signal: AbortSignal,
  ) => Promise<CustomerAddress[]>;
  onSelectAddress?: (address: CustomerAddress) => void;
};

// 실제 네트워크·문의 토큰은 상위 연결 화면(FE-08/20)의 책임이다.
export default function CustomerIntake({
  business,
  status = "ready",
  initialStep = "entry",
  initialVisit = emptyVisitInfo,
  onBackToChat,
  onStart,
  onSaveVisit,
  onReloadVisit,
  onRetry,
  onLookup,
  textOnly = false,
  photosEnabled = !textOnly,
  visitDemo = false,
  preview = false,
  previewFailure,
  addressReadOnly = false,
  onSearchAddresses,
  onSelectAddress,
}: Props) {
  const [step, setStep] = useState<Step>(initialStep);
  const [photoTerms, setPhotoTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [photo, setPhoto] = useState(false);
  const [visit, setVisit] = useState<VisitInfo>({ ...initialVisit });
  const [addressOptions, setAddressOptions] = useState<
    CustomerAddress[] | null
  >(null);
  const [addressLoading, setAddressLoading] = useState(false);
  const [addressError, setAddressError] = useState("");
  const addressRequest = useRef<AbortController | null>(null);
  useEffect(() => () => addressRequest.current?.abort(), []);

  async function findAddress() {
    const query = visit.address.trim();
    if (!onSearchAddresses || addressRequest.current) return;
    if (!query || query.length > 100) {
      setAddressError("도로명과 건물번호를 100자 이내로 입력해 주세요.");
      return;
    }
    const controller = new AbortController();
    addressRequest.current = controller;
    setAddressLoading(true);
    setAddressOptions(null);
    setAddressError("");
    try {
      const values = await onSearchAddresses(query, controller.signal);
      if (!controller.signal.aborted) setAddressOptions(values);
    } catch {
      if (!controller.signal.aborted)
        setAddressError(
          "주소를 검색하지 못했어요. 잠시 후 다시 시도해 주세요.",
        );
    } finally {
      if (addressRequest.current === controller) {
        addressRequest.current = null;
        if (!controller.signal.aborted) setAddressLoading(false);
      }
    }
  }
  const [errors, setErrors] = useState<VisitErrors>({});
  const [requestError, setRequestError] = useState("");
  const hasFieldErrors = Object.values(errors).some(Boolean);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const firstStep = useRef(true);
  const form = useRef<HTMLFormElement>(null);
  const [previewStatus, setPreviewStatus] = useState(status);
  const activeStatus = preview ? previewStatus : status;

  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    heading.current?.focus();
  }, [step]);

  function move(next: Step) {
    setRequestError("");
    setStep(next);
  }

  async function start() {
    if (busy.current || !privacy) return;
    if (!preview && !onStart) return;
    busy.current = true;
    setPending(true);
    setRequestError("");
    try {
      const consents: Parameters<NonNullable<Props["onStart"]>>[0]["consents"] =
        [{ type: "PRIVACY_REQUIRED", termsVersion: business.termsVersion }];
      if (photo && photosEnabled)
        consents.push({ type: "PHOTO", termsVersion: business.termsVersion });
      if (preview) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (previewFailure === "start") throw new Error("preview");
        move("bridge");
      } else await onStart!({ consents });
    } catch (error) {
      setRequestError(
        error instanceof ApiError && error.code === "IDEMPOTENCY_KEY_REUSED"
          ? "이전 요청과 동의 항목이 달라요. 한 번 더 누르면 현재 선택으로 새 문의를 시작해요."
          : error instanceof ApiError &&
              error.code === "INQUIRY_START_RETRY_UNAVAILABLE"
            ? "이전 시작 요청을 그대로 이어갈 수 없어요. 한 번 더 누르면 새 문의를 시작해요."
            : "상담 시작 결과를 확인하지 못했어요. 동의하고 문의를 다시 시작해 주세요.",
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  async function saveVisit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const found = validateVisitInfo(visit, business.workTypes);
    setErrors(found);
    setRequestError("");
    if (Object.keys(found).length) {
      form.current
        ?.querySelector<HTMLInputElement>(`[name="${Object.keys(found)[0]}"]`)
        ?.focus();
      return;
    }
    if (!preview && !onSaveVisit) return;
    busy.current = true;
    setPending(true);
    try {
      if (preview) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        if (previewFailure === "address" || previewFailure === "region") {
          setErrors({
            address:
              previewFailure === "address"
                ? "주소를 확인하지 못했어요. 도로명과 건물번호를 확인해 주세요."
                : "업체의 방문 가능 지역이 아니에요. 주소를 확인하거나 업체에 문의해 주세요.",
          });
          document.getElementById("visit-address")?.focus();
          return;
        }
        if (previewFailure === "visit") throw new Error("preview");
        move("review");
      } else
        await onSaveVisit!({
          ...visit,
          name: visit.name.trim(),
          phone: visit.phone.replace(/[\s-]/g, ""),
          address: visit.address.trim(),
        });
    } catch (error) {
      if (error instanceof VisitInputError) {
        setErrors(error.fields);
        setRequestError(error.message);
        form.current
          ?.querySelector<HTMLInputElement>(
            `[name="${Object.keys(error.fields)[0]}"]`,
          )
          ?.focus();
      } else
        setRequestError(
          "방문정보를 보내지 못했어요. 입력한 내용은 그대로 있어요. 다시 시도해 주세요.",
        );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  function lookup() {
    if (onLookup) onLookup();
    else if (preview) move("lookup");
  }

  function field(
    key: keyof VisitInfo,
    label: string,
    options: {
      optional?: boolean;
      autoComplete?: string;
      type?: string;
      placeholder?: string;
      maxLength: number;
      readOnly?: boolean;
    },
  ) {
    const searchable = key === "address" && onSearchAddresses;
    return (
      <div
        className={
          searchable ? `${styles.field} ${styles.searchField}` : styles.field
        }
      >
        <label htmlFor={`visit-${key}`}>
          {label}
          {options.optional && key !== "addressDetail" && <span> (선택)</span>}
        </label>
        <input
          id={`visit-${key}`}
          name={key}
          type={options.type || "text"}
          inputMode={key === "phone" ? "tel" : undefined}
          autoComplete={options.autoComplete}
          enterKeyHint={searchable ? "search" : undefined}
          onKeyDown={
            searchable
              ? (event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void findAddress();
                  }
                }
              : undefined
          }
          maxLength={options.maxLength}
          placeholder={options.placeholder}
          readOnly={options.readOnly}
          value={visit[key]}
          aria-invalid={Boolean(errors[key])}
          aria-required={!options.optional}
          aria-describedby={errors[key] ? `${key}-error` : undefined}
          onChange={(event) => {
            if (key === "address") {
              addressRequest.current?.abort();
              addressRequest.current = null;
              setAddressLoading(false);
              setAddressOptions(null);
              setAddressError("");
            }
            setVisit({ ...visit, [key]: event.target.value });
            setErrors({ ...errors, [key]: undefined });
            setRequestError("");
          }}
        />
        {searchable && (
          <button
            type="button"
            className={styles.back}
            aria-label="주소 검색"
            aria-busy={addressLoading}
            disabled={addressLoading}
            onClick={() => void findAddress()}
          >
            <Image
              src="/owner/common/search.svg"
              alt=""
              width={22}
              height={22}
            />
          </button>
        )}
        {errors[key] && (
          <p id={`${key}-error`} className={styles.error}>
            {errors[key]}
          </p>
        )}
      </div>
    );
  }

  function termsLink(forPhoto: boolean) {
    return (
      <button
        type="button"
        className={styles.termsLink}
        aria-label={
          forPhoto
            ? "사진 수집·분석 동의 내용 보기"
            : "수집 항목·이용 목적·보관 기간 보기"
        }
        disabled={pending}
        onClick={() => {
          setPhotoTerms(forPhoto);
          move("terms");
        }}
      >
        <Image src="/customer/back.svg" alt="" width={20} height={20} />
      </button>
    );
  }
  const photoOption = photosEnabled && (
    <label className={styles.consent}>
      <input
        type="checkbox"
        checked={photo}
        disabled={pending}
        onChange={(e) => setPhoto(e.target.checked)}
      />
      <span>사진 수집·분석 동의 (선택)</span>
    </label>
  );
  const title =
    step === "terms"
      ? photoTerms
        ? "사진 수집·분석 동의"
        : "상담 전 확인"
      : step === "visit"
        ? "방문 정보"
        : step === "review"
          ? "입력한 방문정보"
          : step === "lookup"
            ? "기존 문의·예약 조회"
            : step === "bridge"
              ? "상담 화면 연결"
              : business.name;
  const back =
    step === "terms"
      ? "entry"
      : step === "visit" && preview
        ? "bridge"
        : step === "review"
          ? "visit"
          : "entry";

  if (activeStatus === "invalid" && step !== "lookup")
    return <LinkGuide invalid />;

  return (
    <main className={styles.shell}>
      {preview && (
        <p className={styles.preview}>
          화면 확인용 · 실제 접수·저장·문자 인증은 하지 않아요.
        </p>
      )}
      {visitDemo && (
        <p className={styles.preview}>
          시연용 접수 · 실제 이름, 연락처, 주소를 입력하지 마세요.
        </p>
      )}
      <header className={styles.header}>
        {step !== "entry" && (
          <button
            className={styles.back}
            type="button"
            disabled={pending}
            aria-label="이전 화면"
            onClick={() =>
              step === "visit" && onBackToChat
                ? onBackToChat(visit)
                : move(back as Step)
            }
          >
            <Image src="/customer/back.svg" alt="" width={22} height={22} />
          </button>
        )}
        <h1 ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {step === "entry" && (preview || onLookup) && (
          <button type="button" className={styles.textButton} onClick={lookup}>
            내 문의
          </button>
        )}
      </header>

      {activeStatus !== "ready" && step !== "lookup" ? (
        <section
          className={styles.content}
          aria-busy={activeStatus === "loading"}
        >
          <h2>{intakeStatusCopy[activeStatus].title}</h2>
          <p role={activeStatus === "loading" ? "status" : undefined}>
            {textOnly && activeStatus === "paused"
              ? "기존 문의나 예약은 업체에 직접 확인해 주세요."
              : intakeStatusCopy[activeStatus].description}
          </p>
          {activeStatus === "paused" && (preview || onLookup) && (
            <button className={styles.primary} onClick={lookup}>
              기존 예약 조회
            </button>
          )}
          {activeStatus === "error" && (
            <button
              className={styles.primary}
              disabled={!preview && !onRetry}
              onClick={() =>
                preview ? setPreviewStatus("ready") : onRetry?.()
              }
            >
              다시 불러오기
            </button>
          )}
          {textOnly ? (
            business.phone && (
              <a href={`tel:${business.phone.replace(/[^0-9+]/g, "")}`}>
                업체에 전화하기
              </a>
            )
          ) : (
            <Link href="/">일로 홈으로 돌아가기</Link>
          )}
        </section>
      ) : (
        <>
          <section
            className={`${styles.content}${step === "terms" ? ` ${styles.termsContent}` : ""}${step === "visit" ? ` ${styles.visitContent}` : ""}`}
          >
            {step === "entry" && (
              <>
                <div className={styles.intro}>
                  <div>
                    <h2>
                      보일러가
                      <br />
                      말썽인가요?
                    </h2>
                    <p>
                      {photosEnabled
                        ? "사진과 증상을 말씀해 주시면"
                        : "증상을 말씀해 주시면"}
                      <br />
                      덕구가 사장님께 전달하겠습니다
                    </p>
                  </div>
                  <div className={styles.mascot}>
                    <Image
                      src="/customer/deokgu-background.svg"
                      alt=""
                      width={82}
                      height={82}
                    />
                    <Image
                      src="/customer/deokgu.png"
                      alt="문의 접수를 돕는 덕구"
                      width={128}
                      height={192}
                      priority
                    />
                  </div>
                </div>
                {!textOnly && <Progress current={1} />}
                <div className={styles.entryConsent}>
                  <div className={styles.consentRow}>
                    <label className={styles.consent}>
                      <input
                        type="checkbox"
                        required
                        checked={privacy}
                        disabled={pending}
                        onChange={(e) => setPrivacy(e.target.checked)}
                      />
                      <span>개인정보 수집·이용 동의 (필수)</span>
                    </label>
                    {termsLink(false)}
                  </div>
                  {photosEnabled && (
                    <div className={styles.consentRow}>
                      {photoOption}
                      {termsLink(true)}
                    </div>
                  )}
                </div>
                {!preview && !onStart && (
                  <p className={styles.hint}>
                    상담 연결을 준비하고 있어요. 아직 새 문의를 접수하지 않아요.
                  </p>
                )}
              </>
            )}

            {step === "terms" && (
              <div className={styles.terms}>
                <div className={styles.headingGroup}>
                  <h2 className={styles.pageTitle}>
                    {photoTerms
                      ? "사진 전송은 선택이에요"
                      : "상담 전에 확인해 주세요"}
                  </h2>
                  <p>
                    {photoTerms
                      ? "동의하지 않아도 글로 상담할 수 있어요."
                      : textOnly
                        ? "개인정보는 문의를 받고 상담을 진행하는 데 사용해요."
                        : "개인정보는 문의를 받고 방문 예약을 진행하는 데 사용해요."}
                  </p>
                </div>
                <dl className={styles.panel}>
                  <div>
                    <dt>수집 항목</dt>
                    <dd>
                      {photoTerms
                        ? "상담 중 직접 첨부한 사진"
                        : textOnly
                          ? photosEnabled
                            ? "고객이 입력한 상담 내용과 별도 동의한 첨부 사진"
                            : "고객이 입력한 상담 내용"
                          : photosEnabled
                            ? "상담 내용·첨부 사진·이름·연락처·방문 주소"
                            : "상담 내용·이름·연락처·방문 주소"}
                    </dd>
                  </div>
                  <div>
                    <dt>이용 목적</dt>
                    <dd>
                      {photoTerms
                        ? "보일러 사진에서 제조사·모델명·오류코드 확인"
                        : textOnly
                          ? "문의 접수·상담"
                          : "문의 접수·상담·방문 예약 및 업무 안내"}
                    </dd>
                  </div>
                </dl>
                <div className={styles.subtlePanel}>
                  <strong>보관·삭제 기준</strong>
                  <p>
                    {textOnly && !photosEnabled
                      ? "상담: 종료 후 30일"
                      : "상담·사진: 종료 후 30일"}
                    <br />
                    {!textOnly && (
                      <>
                        예약·정리된 정보: 종료 후 90일
                        <br />
                      </>
                    )}
                    미예약 문의: 마지막 활동 후 30일
                    <br />
                    접근 기록: 365일
                  </p>
                  <p className={styles.hint}>
                    별도 보관 근거가 있는 정보는 제외합니다.
                  </p>
                </div>
                <p className={styles.hint}>
                  고객 대화·사진은 별도 동의 없이 AI 학습에 사용하지 않아요.
                  필수 동의 전에는 접수를 시작하지 않습니다.
                </p>
              </div>
            )}

            {step === "bridge" && (
              <>
                <h2>다음은 사진·증상 상담이에요</h2>
                <p>이 구간은 FE-05 채팅 화면에서 이어집니다.</p>
                <p>
                  지금은 FE-03 화면 확인 중이에요. 아래 버튼으로 상담 이후의
                  방문정보 화면을 확인할 수 있어요.
                </p>
              </>
            )}

            {step === "visit" && (
              <>
                <Progress current={2} />
                <h2>어디로 방문하면 될까요?</h2>
                {pending && (
                  <p className={styles.visitPending} role="status">
                    주소와 서비스 지역을 확인하고 있어요. 입력한 내용은 그대로
                    남아 있어요.
                  </p>
                )}
                {!pending && hasFieldErrors && (
                  <p className={styles.visitInvalid} role="alert">
                    입력한 내용은 그대로 남아 있어요. 표시된 항목만 고쳐 주세요.
                  </p>
                )}
                <form
                  ref={form}
                  id="visit-form"
                  noValidate
                  onSubmit={saveVisit}
                >
                  <fieldset className={styles.group} disabled={pending}>
                    <legend>연락받을 정보</legend>
                    <div className={styles.contactRow}>
                      {field("name", "이름", {
                        autoComplete: "name",
                        placeholder: "이름 입력",
                        maxLength: 50,
                      })}
                      {field("phone", "휴대전화", {
                        type: "tel",
                        autoComplete: "tel-national",
                        placeholder: "010-0000-0000",
                        maxLength: 20,
                      })}
                    </div>
                    <div className={styles.field}>
                      <label htmlFor="visit-workTypeId">
                        작업 유형 <span>(선택)</span>
                      </label>
                      <select
                        id="visit-workTypeId"
                        name="workTypeId"
                        value={visit.workTypeId}
                        aria-invalid={Boolean(errors.workTypeId)}
                        aria-describedby={
                          errors.workTypeId ? "workTypeId-error" : undefined
                        }
                        onChange={(e) => {
                          setVisit({ ...visit, workTypeId: e.target.value });
                          setErrors({ ...errors, workTypeId: undefined });
                          setRequestError("");
                        }}
                      >
                        <option value="">잘 모르겠어요 · 선택 안 함</option>
                        {business.workTypes.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                      {errors.workTypeId && (
                        <p id="workTypeId-error" className={styles.error}>
                          {errors.workTypeId}
                        </p>
                      )}
                    </div>
                  </fieldset>
                  <fieldset className={styles.group} disabled={pending}>
                    <legend>방문 장소</legend>
                    {field("address", "방문 주소", {
                      autoComplete: "address-line1",
                      placeholder: "도로명과 건물번호 입력",
                      maxLength: 200,
                      readOnly: addressReadOnly,
                    })}
                    {onSearchAddresses &&
                      (addressLoading || addressError || addressOptions) && (
                        <div className={styles.addressLookup}>
                          {addressLoading && (
                            <p className={styles.hint} role="status">
                              주소를 찾고 있어요…
                            </p>
                          )}
                          {addressError && (
                            <p className={styles.error} role="alert">
                              {addressError}
                            </p>
                          )}
                          {addressOptions?.length === 0 && (
                            <p className={styles.hint} role="status">
                              검색 결과가 없어요. 도로명과 건물번호를 확인해
                              주세요.
                            </p>
                          )}
                          {Boolean(addressOptions?.length) && (
                            <ul
                              className={styles.addressResults}
                              aria-label="주소 검색 결과"
                            >
                              {addressOptions?.map((option, index) => (
                                <li key={`${option.address}-${index}`}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onSelectAddress?.(option);
                                      setVisit({
                                        ...visit,
                                        address: option.address,
                                      });
                                      setErrors({
                                        ...errors,
                                        address: undefined,
                                      });
                                      setAddressOptions(null);
                                      setRequestError("");
                                    }}
                                  >
                                    {option.address}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    {field("addressDetail", "상세 주소", {
                      optional: true,
                      autoComplete: "address-line2",
                      placeholder: "건물명·동·호수",
                      maxLength: 200,
                    })}
                    {field("accessNote", "추가 요청", {
                      optional: true,
                      placeholder: "주차·출입 안내를 적어주세요.",
                      maxLength: visitAccessNoteMaxLength,
                    })}
                    <p className={styles.hint}>
                      주소로 서비스 가능 지역을 확인해요.
                    </p>
                  </fieldset>
                </form>
                {!preview && !onSaveVisit && (
                  <p className={styles.hint}>
                    방문정보 저장 연결을 준비하고 있어요.
                  </p>
                )}
              </>
            )}

            {step === "review" && (
              <>
                <h2>입력한 내용을 확인해 주세요</h2>
                <dl className={styles.review}>
                  <dt>이름</dt>
                  <dd>{visit.name}</dd>
                  <dt>휴대전화</dt>
                  <dd>
                    {visit.phone} <span>미인증</span>
                  </dd>
                  <dt>방문 주소</dt>
                  <dd>
                    {visit.address}
                    <br />
                    {visit.addressDetail}
                  </dd>
                  <dt>작업 유형</dt>
                  <dd>
                    {business.workTypes.find((t) => t.id === visit.workTypeId)
                      ?.name || "선택 안 함"}
                  </dd>
                  {visit.accessNote && (
                    <>
                      <dt>추가 요청</dt>
                      <dd>{visit.accessNote}</dd>
                    </>
                  )}
                </dl>
                <p>
                  화면에서 입력한 내용이에요. 서버 저장·주소 확인·예약 확정은
                  하지 않았어요.
                </p>
              </>
            )}

            {step === "lookup" && (
              <>
                <h2>본인 확인 후 조회할 수 있어요</h2>
                <p>
                  기존 상담·예약 조회와 문자 인증은 FE-20에서 연결합니다. 지금은
                  조회 화면 연결 지점만 확인할 수 있어요.
                </p>
              </>
            )}
            {requestError && !hasFieldErrors && (
              <div role="alert">
                <p className={styles.error}>{requestError}</p>
                {onReloadVisit && (
                  <button
                    type="button"
                    className={styles.textButton}
                    onClick={onReloadVisit}
                    disabled={pending}
                  >
                    저장된 정보 불러오기
                  </button>
                )}
              </div>
            )}
          </section>
          <footer className={styles.footer}>
            {step === "entry" && (
              <button
                type="button"
                className={styles.primary}
                disabled={!privacy || pending || (!preview && !onStart)}
                onClick={start}
              >
                {pending ? "상담 시작 중…" : "동의하고 문의 시작"}
              </button>
            )}
            {step === "terms" && (
              <button
                className={styles.primary}
                type="button"
                onClick={() => move("entry")}
              >
                내용 확인 · 돌아가기
              </button>
            )}
            {step === "bridge" && preview && (
              <button
                type="button"
                className={styles.primary}
                onClick={() => move("visit")}
              >
                방문정보 화면 확인
              </button>
            )}
            {step === "visit" && (
              <button
                className={`${styles.primary}${pending ? ` ${styles.pendingButton}` : ""}`}
                type="submit"
                form="visit-form"
                disabled={
                  pending || hasFieldErrors || (!preview && !onSaveVisit)
                }
              >
                {pending ? "접수 내용 확인 중" : "접수 내용 확인"}
              </button>
            )}
            {step === "review" && (
              <button className={styles.primary} onClick={() => move("visit")}>
                방문정보 수정
              </button>
            )}
            {step === "lookup" && (
              <button className={styles.primary} onClick={() => move("entry")}>
                돌아가기
              </button>
            )}
          </footer>
        </>
      )}
    </main>
  );
}

export function Progress({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol className={styles.progress} aria-label="접수 단계">
      {["사진·증상", "방문 정보", "방문시간"].map((label, i) => (
        <li key={label} aria-current={i + 1 === current ? "step" : undefined}>
          <span
            className={
              i + 1 < current
                ? styles.complete
                : i + 1 === current
                  ? styles.current
                  : styles.number
            }
          >
            {i + 1 < current ? (
              <Image
                src="/customer/check.svg"
                alt="완료"
                width={14}
                height={14}
              />
            ) : (
              i + 1
            )}
          </span>
          <span>{label}</span>
        </li>
      ))}
    </ol>
  );
}
