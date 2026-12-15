"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { StatusPanel } from "../_components/status-panel";
import styles from "../_components/owner-auth.module.css";
import {
  authErrorMessage,
  blockStatusCopy,
  loginNoticeMessage,
} from "@/lib/owner-auth/messages";
import { requestVerificationCode, verifyCode } from "@/lib/owner-auth/mock-api";
import { ApiError } from "@/lib/api";
import {
  confirmOwnerVerification,
  requestOwnerVerification,
} from "@/lib/owner-auth/api";
import {
  formatPhone,
  formatSeconds,
  isValidPhone,
  normalizeCode,
  normalizePhone,
} from "@/lib/owner-auth/phone";
import { saveLiveSession, saveSession } from "@/lib/owner-auth/session";
import type { AccountBlockStatus, LoginNotice } from "@/lib/owner-auth/types";
import { useOwnerSession } from "@/lib/owner-auth/use-owner-session";

const HOME_PATH = "/owner";
const koreaRetryTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "long",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

function keepResendDeadline(phone: string, preview: boolean, candidate = 0) {
  if (!isValidPhone(phone)) return 0;
  const key = `ilro.owner.resend.${preview ? "preview" : "live"}.${phone}`;
  const now = Date.now();
  const active = (value: number) =>
    Number.isFinite(value) && value > now && value <= now + 86_405_000
      ? value
      : 0;
  let deadline = active(candidate);
  try {
    // Keep only a timestamp per number in this tab. Never store the OTP here.
    const saved = active(Number(window.sessionStorage.getItem(key)));
    deadline = Math.max(deadline, saved);
    if (deadline > saved) window.sessionStorage.setItem(key, String(deadline));
    else if (!deadline) window.sessionStorage.removeItem(key);
  } catch {
    // The server still enforces limits if the browser blocks storage.
  }
  return deadline;
}

type Blocked = { status: AccountBlockStatus; rejectReason?: string };

const blockedCodes: Record<string, AccountBlockStatus> = {
  OWNER_NOT_REGISTERED: "NOT_REGISTERED",
  OWNER_APPROVAL_PENDING: "APPROVAL_PENDING",
  OWNER_REJECTED: "APPROVAL_REJECTED",
  OWNER_RESTRICTED: "SUSPENDED",
  OWNER_WITHDRAWN: "SUSPENDED",
};

export function OwnerLoginFlow({
  notice,
  preview,
}: {
  notice?: LoginNotice;
  preview: boolean;
}) {
  const router = useRouter();
  const session = useOwnerSession();

  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const [clock, setClock] = useState(0);
  const [expiresAt, setExpiresAt] = useState(0);
  const [resendAt, setResendAt] = useState(0);
  const expiresIn = Math.max(0, Math.ceil((expiresAt - clock) / 1000));
  const cooldown = Math.max(0, Math.ceil((resendAt - clock) / 1000));
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [blocked, setBlocked] = useState<Blocked | null>(null);
  // 요청마다 번호표를 붙여, 응답이 오기 전에 번호 변경·재발송·초기화가 있었으면
  // 늦게 온 응답(성공·오류 모두)은 화면에 적용하지 않습니다.
  const requestId = useRef(0);
  const verificationId = useRef<number | null>(null);
  const busy = sending || verifying;
  const signedIn =
    session.status === "active" &&
    Boolean(session.session.accessToken) !== preview;

  // 유효한 로그인이 있으면 다시 인증하지 않고 홈으로 보냅니다.
  useEffect(() => {
    if (signedIn) router.replace(HOME_PATH);
  }, [signedIn, router]);

  // 인증번호 유효시간·재발송 대기시간 카운트다운
  const ticking = expiresIn > 0 || cooldown > 0;
  useEffect(() => {
    if (!ticking) return;
    const update = () => setClock(Date.now());
    const id = window.setInterval(update, 1000);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", update);
    };
  }, [ticking]);

  const codeSent = sentTo !== null;
  const codeExpired = codeSent && !locked && expiresIn === 0;
  const topNotice: LoginNotice | undefined =
    session.status === "expired" ? "SESSION_EXPIRED" : notice;

  function handlePhoneChange(value: string) {
    if (busy) return;
    const digits = normalizePhone(value);
    if (digits !== phone) {
      requestId.current += 1;
      setClock(Date.now());
      setResendAt(keepResendDeadline(digits, preview));
    }
    setPhone(digits);
    setPhoneError(null);
    // 번호를 바꾸면 이전 인증은 다시 쓰지 않습니다.
    if (sentTo !== null && digits !== sentTo) {
      setSentTo(null);
      setCode("");
      setCodeError(null);
      setLocked(false);
      verificationId.current = null;
      setExpiresAt(0);
    }
  }

  function updateRetryTime(deadline: number, requested = phone) {
    setClock(Date.now());
    setResendAt(keepResendDeadline(requested, preview, deadline));
  }

  function handleLiveError(error: unknown, stage: "send" | "verify") {
    const code = error instanceof ApiError ? error.code : "";
    const details =
      error instanceof ApiError &&
      error.result &&
      typeof error.result === "object"
        ? (error.result as Record<string, unknown>)
        : {};
    if (Object.hasOwn(blockedCodes, code)) {
      setBlocked({
        status: blockedCodes[code],
        rejectReason:
          typeof details.rejectionReason === "string"
            ? details.rejectionReason
            : undefined,
      });
      return;
    }
    const now = Date.now();
    const serverTime =
      typeof details.retryAt === "string" ? Date.parse(details.retryAt) : 0;
    const retry =
      serverTime > now
        ? Math.ceil((serverTime - now) / 1000)
        : typeof details.retryAfterSeconds === "number" &&
            Number.isFinite(details.retryAfterSeconds) &&
            details.retryAfterSeconds > 0
          ? details.retryAfterSeconds
          : undefined;
    if (retry)
      updateRetryTime(serverTime > now ? serverTime : now + retry * 1000);
    if (stage === "send") {
      setPhoneError(
        authErrorMessage(
          code === "VERIFICATION_RESEND_TOO_SOON" ||
            code === "VERIFICATION_SEND_LIMITED" ||
            code === "TOO_MANY_REQUESTS"
            ? "SEND_LIMIT"
            : "SEND_FAILED",
          { retryAfterSec: retry },
        ),
      );
      return;
    }
    if (code === "VERIFICATION_CODE_MISMATCH") {
      setCodeError(
        authErrorMessage("CODE_MISMATCH", {
          remainingAttempts:
            typeof details.attemptsLeft === "number"
              ? details.attemptsLeft
              : undefined,
        }),
      );
    } else if (code === "VERIFICATION_ATTEMPTS_EXCEEDED") {
      setLocked(true);
      setExpiresAt(0);
      setCodeError(authErrorMessage("ATTEMPT_LIMIT", { retryAfterSec: retry }));
    } else if (
      [
        "VERIFICATION_EXPIRED",
        "VERIFICATION_ALREADY_USED",
        "VERIFICATION_NOT_FOUND",
      ].includes(code)
    ) {
      setExpiresAt(0);
      setCodeError(authErrorMessage("CODE_EXPIRED"));
    } else {
      setCodeError("로그인하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.");
    }
  }

  async function handleSend() {
    if (!isValidPhone(phone)) {
      setPhoneError(authErrorMessage("INVALID_PHONE"));
      return;
    }
    if (busy) return;
    const deadline = Math.max(resendAt, keepResendDeadline(phone, preview));
    if (deadline > Date.now()) {
      updateRetryTime(deadline);
      return;
    }
    const requested = phone;
    const id = ++requestId.current;
    setSending(true);
    setPhoneError(null);
    try {
      if (!preview) {
        const result = await requestOwnerVerification(requested);
        if (id !== requestId.current) return;
        verificationId.current = result.verificationId;
        setSentTo(requested);
        setCode("");
        setCodeError(null);
        setLocked(false);
        setExpiresAt(Date.parse(result.expiresAt));
        updateRetryTime(Date.parse(result.resendAvailableAt), requested);
        return;
      }
      const res = await requestVerificationCode(requested);
      if (id !== requestId.current) return;
      if (res.ok) {
        setSentTo(requested);
        setCode("");
        setCodeError(null);
        setLocked(false);
        const now = Date.now();
        setExpiresAt(now + res.expiresInSec * 1000);
        updateRetryTime(now + res.resendAfterSec * 1000, requested);
      } else if ("status" in res) {
        setBlocked({ status: res.status, rejectReason: res.rejectReason });
      } else {
        setPhoneError(
          authErrorMessage(res.code, { retryAfterSec: res.retryAfterSec }),
        );
        if (res.code === "SEND_LIMIT" && res.retryAfterSec) {
          updateRetryTime(Date.now() + res.retryAfterSec * 1000, requested);
        }
      }
    } catch (error) {
      if (id === requestId.current) {
        if (preview) setPhoneError(authErrorMessage("SEND_FAILED"));
        else handleLiveError(error, "send");
      }
    } finally {
      setSending(false);
    }
  }

  async function handleVerify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sentTo || code.length !== 6 || codeExpired || locked || busy) return;
    const id = requestId.current;
    setVerifying(true);
    setCodeError(null);
    try {
      if (!preview) {
        if (verificationId.current === null) return;
        const result = await confirmOwnerVerification(
          verificationId.current,
          code,
        );
        if (id !== requestId.current) return;
        saveLiveSession({
          accessToken: result.accessToken,
          expiresAt: Date.parse(result.expiresAt),
          businessName: result.owner.businessName,
          loginPhone: sentTo,
          name: "",
          businessPhone: "",
        });
        router.replace(HOME_PATH);
        return;
      }
      const res = await verifyCode(sentTo, code);
      if (id !== requestId.current) return;
      if (res.result === "SIGNED_IN") {
        saveSession(res.profile);
        router.replace(HOME_PATH);
        return;
      }
      if (res.result === "BLOCKED") {
        setBlocked({ status: res.status, rejectReason: res.rejectReason });
        return;
      }
      setCodeError(
        authErrorMessage(res.code, {
          remainingAttempts: res.remainingAttempts,
          retryAfterSec: res.retryAfterSec,
        }),
      );
      if (res.code === "ATTEMPT_LIMIT") {
        setLocked(true);
        setExpiresAt(0);
        if (res.retryAfterSec)
          updateRetryTime(Date.now() + res.retryAfterSec * 1000, sentTo);
      }
      if (res.code === "CODE_EXPIRED") setExpiresAt(0);
    } catch (error) {
      if (id === requestId.current) {
        if (preview) setCodeError("연결을 확인한 뒤 다시 시도해 주세요.");
        else handleLiveError(error, "verify");
      }
    } finally {
      setVerifying(false);
    }
  }

  function resetToStart() {
    requestId.current += 1;
    setBlocked(null);
    setPhone("");
    setSentTo(null);
    setCode("");
    setCodeError(null);
    setPhoneError(null);
    setLocked(false);
    verificationId.current = null;
    setExpiresAt(0);
    setResendAt(0);
  }

  if (session.status === "loading" || signedIn) {
    return (
      <main className={styles.page}>
        <p className={styles.hint} aria-live="polite">
          로그인 상태를 확인하고 있어요…
        </p>
      </main>
    );
  }

  if (blocked) {
    const copy = blockStatusCopy(blocked.status, blocked.rejectReason);
    return (
      <main className={styles.page}>
        <header className={styles.header}>
          <p className={styles.brand}>일로 · 사장님</p>
        </header>
        <StatusPanel
          title={copy.title}
          body={copy.body}
          tone={
            blocked.status === "APPROVAL_REJECTED" ||
            blocked.status === "SUSPENDED"
              ? "error"
              : "info"
          }
        />
        <p className={styles.info}>
          업체 등록·연결·이용 상태는 운영팀이 확인해요. 고객·예약 정보는 승인과
          업체 연결이 끝난 뒤에 볼 수 있어요.
        </p>
        <div className={styles.footer}>
          <button
            type="button"
            className={`${styles.button} ${styles.secondary} ${styles.full}`}
            onClick={resetToStart}
          >
            다른 번호로 로그인
          </button>
        </div>
      </main>
    );
  }

  const phoneErrorId = "owner-phone-error";
  const codeHelpId = "owner-code-help";

  const sendButton = (
    <button
      type={codeSent ? "button" : "submit"}
      className={
        codeSent ? styles.resend : `${styles.button} ${styles.primary}`
      }
      title={
        cooldown > 0
          ? `다음 발송 가능 시각 (한국 시간): ${koreaRetryTime.format(resendAt)}`
          : undefined
      }
      onClick={codeSent ? handleSend : undefined}
      disabled={busy || cooldown > 0 || phone.length < 10}
    >
      {sending
        ? "보내는 중…"
        : cooldown > 0
          ? `다시 받기 ${formatSeconds(cooldown)}`
          : codeSent
            ? "다시 받기"
            : "인증번호 받기"}
    </button>
  );

  return (
    <main className={`${styles.page} ${styles.loginPage}`}>
      {preview && (
        <p className={styles.previewNotice}>
          화면 확인용 · 문자는 발송하지 않아요.
        </p>
      )}

      <header className={styles.loginHero}>
        <div>
          <Image
            src="/owner/common/ilro-wordmark.svg"
            width={56}
            height={36}
            alt="일로"
            priority
          />
          <h1 className={styles.title}>사장님 로그인</h1>
          <p className={styles.description}>
            업체에 등록한 번호로
            <br />
            인증해 주세요.
          </p>
        </div>
        <div className={styles.loginArt} aria-hidden="true">
          <Image
            className={styles.loginArtBg}
            src="/owner/common/deokgu-bg.svg"
            width={110}
            height={110}
            alt=""
          />
          <Image
            className={styles.loginArtMotif}
            src="/owner/common/record-motif.svg"
            width={118}
            height={116}
            alt=""
          />
          <Image
            className={styles.loginArtDuck}
            src="/customer/deokgu.png"
            width={104}
            height={144}
            alt=""
            priority
          />
        </div>
      </header>

      {topNotice && (
        <p className={styles.notice} role="status">
          {loginNoticeMessage(topNotice)}
        </p>
      )}

      <form
        className={styles.loginForm}
        onSubmit={
          codeSent
            ? handleVerify
            : (event) => {
                event.preventDefault();
                void handleSend();
              }
        }
        noValidate
      >
        <div className={styles.field}>
          <label className={styles.label} htmlFor="owner-phone">
            휴대전화번호
          </label>
          <input
            id="owner-phone"
            className={styles.input}
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            placeholder="010-0000-0000"
            value={formatPhone(phone)}
            onChange={(e) => handlePhoneChange(e.target.value)}
            disabled={busy}
            aria-invalid={phoneError ? true : undefined}
            aria-describedby={phoneError ? phoneErrorId : undefined}
          />
          {phoneError && (
            <p id={phoneErrorId} className={styles.error} role="alert">
              {phoneError}
            </p>
          )}
        </div>
        {!codeSent ? (
          sendButton
        ) : (
          <>
            <div className={styles.field}>
              <div className={styles.codeHeading}>
                <label className={styles.label} htmlFor="owner-code">
                  문자 인증번호
                </label>
                {sendButton}
              </div>
              <div className={styles.inputWrap}>
                <input
                  id="owner-code"
                  className={styles.input}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="6자리 입력"
                  autoFocus
                  maxLength={6}
                  value={code}
                  onChange={(e) => {
                    setCode(normalizeCode(e.target.value));
                    setCodeError(null);
                  }}
                  disabled={locked || codeExpired || busy}
                  aria-invalid={codeError || codeExpired ? true : undefined}
                  aria-describedby={codeHelpId}
                />
                {expiresIn > 0 && (
                  <span
                    className={styles.timer}
                    role="timer"
                    aria-label="인증 남은 시간"
                  >
                    {formatSeconds(expiresIn)}
                  </span>
                )}
              </div>
              <div id={codeHelpId} aria-live="polite">
                {codeError ? (
                  <p className={styles.error}>{codeError}</p>
                ) : codeExpired ? (
                  <p className={styles.error}>
                    {authErrorMessage("CODE_EXPIRED")}
                  </p>
                ) : null}
              </div>
            </div>
            <button
              type="submit"
              className={`${styles.button} ${styles.primary} ${styles.full} ${verifying ? styles.loading : ""}`}
              disabled={code.length !== 6 || codeExpired || locked || busy}
              aria-busy={verifying || undefined}
            >
              {verifying ? "확인하고 있어요…" : "로그인"}
            </button>
          </>
        )}
      </form>
      <nav className={styles.loginHelp} aria-label="로그인 도움">
        <Link href="/owner/account/phone-change">번호 변경·로그인 도움</Link>
        <Link href="/owner/support">업체 등록 문의</Link>
      </nav>
      <Link className={styles.adminLink} href="/admin/login">
        운영 계정 로그인
      </Link>
    </main>
  );
}
