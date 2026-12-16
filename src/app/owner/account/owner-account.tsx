"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { StatusPanel } from "../_components/status-panel";
import { DetailHeader, Row } from "../business/controls";
import ProfilePhoto from "../business/profile-photo";
import s from "../business/business.module.css";
import ui from "../settings/settings.module.css";
import { InstallGuide } from "../_components/install-guide";
import { useLoad } from "../_components/use-load";
import styles from "../_components/owner-auth.module.css";
import { Chevron } from "../_components/inquiry-icon";
import { ApiError } from "@/lib/api";
import {
  getOwnerMe,
  logoutOwner,
  saveOwnerName,
  type OwnerMe,
} from "@/lib/owner-auth/api";
import { unsubscribeBeforeLogout } from "@/lib/owner-work/push";
import { formatPhone, maskPhone } from "@/lib/owner-auth/phone";
import {
  clearSession,
  updateSessionName,
  type OwnerSession,
} from "@/lib/owner-auth/session";
import { useOwnerSession } from "@/lib/owner-auth/use-owner-session";
import type { LoadResult } from "@/lib/owner-inquiries/types";
import { OwnerWithdrawal } from "./owner-withdrawal";

const NAME_MAX = 20;

export function OwnerAccount() {
  const router = useRouter();
  const session = useOwnerSession();

  // 만료된 로그인은 재인증 화면으로 보냅니다.
  useEffect(() => {
    if (session.status === "expired") {
      router.replace("/owner/login?reason=expired");
    }
  }, [session.status, router]);

  if (session.status === "loading" || session.status === "expired") {
    return (
      <main className={styles.page}>
        <p className={styles.hint} aria-live="polite">
          로그인 상태를 확인하고 있어요…
        </p>
      </main>
    );
  }

  if (session.status === "none") {
    return (
      <main className={styles.page}>
        <StatusPanel
          title="로그인이 필요해요."
          body="계정 정보는 문자 인증으로 로그인한 뒤 볼 수 있어요."
        />
        <Link
          href="/owner/login"
          className={`${styles.button} ${styles.primary} ${styles.full}`}
        >
          로그인하러 가기
        </Link>
      </main>
    );
  }

  if (session.session.accessToken)
    return (
      <LiveAccount
        key={session.session.accessToken}
        token={session.session.accessToken}
      />
    );

  return (
    <AccountDetails
      key={session.session.loginPhone}
      session={session.session}
      onLogout={() => {
        clearSession();
        router.replace("/owner/login?reason=logout");
      }}
    />
  );
}

function LiveAccount({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const expire = useCallback(() => {
    clearSession();
    router.replace("/owner/login?reason=expired");
  }, [router]);
  const load = useCallback(async (): Promise<LoadResult<OwnerMe>> => {
    try {
      return { ok: true, data: await getOwnerMe(token) };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) expire();
      return { ok: false, code: "LOAD_FAILED" };
    }
  }, [token, expire]);
  const { result, reload } = useLoad(load);

  async function logout() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      // 같은 기기로 다른 사람이 로그인해도 이전 사장님 알림이 오지 않게 먼저 구독을 지웁니다. (B-27)
      await unsubscribeBeforeLogout(token);
      await logoutOwner(token);
      clearSession();
      router.replace("/owner/login?reason=logout");
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) expire();
      else
        setError("로그아웃하지 못했어요. 연결을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  const [saved, setSaved] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const owner = result?.ok ? result.data : null;
  const original = saved ?? owner?.ownerName ?? "";
  const name = draft ?? original;
  async function save() {
    if (busy || !owner || !name.trim()) return;
    setError("");
    setBusy(true);
    setSuccess(false);
    try {
      const updated = await saveOwnerName(
        token,
        name,
        AbortSignal.timeout(8000),
      );
      if (updated.ownerId !== owner.ownerId || !updated.ownerName)
        throw new Error();
      setSaved(updated.ownerName);
      setDraft(null);
      setSuccess(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) expire();
      else setError("이름을 저장하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className={`${styles.page} ${s.page} ${ui.page}`}>
      <DetailHeader
        href="/owner/business"
        title="내 계정"
        backLabel="뒤로 가기"
      />
      {!result ? (
        <p role="status">계정 정보를 불러오고 있어요…</p>
      ) : owner ? (
        <>
          <div className={ui.identity}>
            <ProfilePhoto token={token} expire={expire} mode="view" />
            <div>
              <h2>{owner.businessName}</h2>
              <p className={ui.hint}>사장님 계정</p>
            </div>
          </div>
          <label className={styles.field}>
            <span className={styles.label}>이름</span>
            <input
              className={styles.input}
              autoComplete="name"
              disabled={busy}
              maxLength={50}
              value={name}
              onChange={(e) => {
                setDraft(e.target.value);
                setError("");
                setSuccess(false);
              }}
            />
          </label>
          <Link className={ui.phone} href="/owner/account/phone-change">
            로그인 번호 변경 요청<span>{maskPhone(owner.phone)}</span>
          </Link>
        </>
      ) : (
        <StatusPanel
          title="계정 정보를 불러오지 못했어요."
          body="잠시 후 다시 시도해 주세요."
          tone="error"
        >
          <button className={ui.secondary} onClick={() => void reload()}>
            다시 시도
          </button>
        </StatusPanel>
      )}
      <div className={ui.divider}>
        <Row name="업체 운영" icon="business" href="/owner/business" />
        <div className={styles.installGuide}>
          <Row
            name="홈 화면에 추가"
            icon="install"
            href="/owner/business/install?from=account"
          />
        </div>
      </div>
      <div className={`${ui.divider} ${ui.exit}`}>
        <button type="button" disabled={busy} onClick={() => void logout()}>
          로그아웃
        </button>
        {result?.ok && (
          <OwnerWithdrawal
            key={result.data.ownerId}
            token={token}
            ownerId={result.data.ownerId}
            phone={result.data.phone}
            onSuccess={() => {
              clearSession();
              router.replace("/owner/login?reason=withdrawn");
            }}
          />
        )}
      </div>
      <footer className={ui.footer}>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {success && (
          <p className={ui.status} role="status">
            이름을 저장했어요.
          </p>
        )}
        <button
          disabled={busy}
          onClick={() => {
            if (draft === null) return router.replace("/owner/business");
            setDraft(null);
            setError("");
            setSuccess(false);
          }}
        >
          취소
        </button>
        <button
          disabled={busy || !name.trim() || name.trim() === original}
          onClick={() => void save()}
        >
          저장
        </button>
      </footer>
    </main>
  );
}

function AccountDetails({
  session,
  onLogout,
}: {
  session: OwnerSession;
  onLogout: () => void;
}) {
  const [name, setName] = useState(session.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const trimmed = name.trim();
  const changed = trimmed !== session.name;

  function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed) {
      setNameError("이름을 입력해 주세요.");
      return;
    }
    if (trimmed.length > NAME_MAX) {
      setNameError(`이름은 ${NAME_MAX}자 이내로 입력해 주세요.`);
      return;
    }
    updateSessionName(session, trimmed);
    setName(trimmed);
    setSaved(true);
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link href="/owner" className={styles.backLink} aria-label="뒤로 가기">
          <Chevron back />
        </Link>
        <h1 className={styles.headerTitle}>내 계정</h1>
      </header>

      <form className={styles.section} onSubmit={handleSave} noValidate>
        <h2 className={styles.sectionTitle}>내 정보</h2>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="owner-name">
            이름
          </label>
          <input
            id="owner-name"
            className={styles.input}
            value={name}
            maxLength={NAME_MAX + 5}
            autoComplete="name"
            onChange={(e) => {
              setName(e.target.value);
              setNameError(null);
              setSaved(false);
            }}
            aria-invalid={nameError ? true : undefined}
            aria-describedby="owner-name-help"
          />
          <div id="owner-name-help" aria-live="polite">
            {nameError ? (
              <p className={styles.error}>{nameError}</p>
            ) : saved ? (
              <p className={styles.hint}>이름을 저장했어요.</p>
            ) : null}
          </div>
        </div>
        <button
          type="submit"
          className={`${styles.button} ${styles.secondary} ${styles.full}`}
          disabled={!changed}
        >
          이름 저장
        </button>
      </form>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>로그인 번호</h2>
        <div className={styles.card}>
          <p className={styles.cardLabel}>문자 인증에 쓰는 개인 휴대전화번호</p>
          <p className={styles.cardValue}>{maskPhone(session.loginPhone)}</p>
        </div>
        <p className={styles.hint}>
          운영팀 확인과 새 번호 인증이 끝날 때까지는 기존 번호로 로그인해
          주세요.
        </p>
        <Link
          href="/owner/account/phone-change"
          className={`${styles.button} ${styles.secondary} ${styles.full}`}
        >
          로그인 번호 변경 요청
        </Link>
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>연결된 업체</h2>
        <div className={styles.card}>
          <p className={styles.cardLabel}>업체명</p>
          <p className={styles.cardValue}>{session.businessName}</p>
        </div>
        <div className={styles.card}>
          <p className={styles.cardLabel}>
            업체 대표 연락처 (고객에게 보이는 번호)
          </p>
          <p className={styles.cardValue}>
            {formatPhone(session.businessPhone)}
          </p>
        </div>
        <p className={styles.hint}>
          대표 연락처를 바꿔도 로그인 번호는 그대로예요.
        </p>
      </section>

      <InstallGuide />
      <div className={styles.footer}>
        <button
          type="button"
          className={`${styles.button} ${styles.secondary} ${styles.full}`}
          onClick={onLogout}
        >
          로그아웃
        </button>
      </div>
    </main>
  );
}
