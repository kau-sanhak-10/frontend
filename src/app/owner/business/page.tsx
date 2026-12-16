"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { InquirySource } from "@/lib/owner-inquiries/source";
import type { SettingsData } from "@/lib/owner-settings";
import { OwnerGate } from "../_components/owner-gate";
import { OwnerTabBar } from "../_components/owner-tab-bar";
import { InstallInstructions } from "../_components/install-guide";
import { IntakeLinkContent } from "../link/intake-link";
import { useOwnerSettings } from "../settings/owner-settings";
import ProfilePhoto from "./profile-photo";
import auth from "../_components/owner-auth.module.css";
import s from "./business.module.css";

const icons = {
  region: (
    <>
      <path d="M19.7 10c0 5-7.7 12-7.7 12S4.3 15 4.3 10a7.7 7.7 0 0 1 15.4 0Z" />
      <circle className={s.mark} cx="12" cy="10" r="2.7" />
    </>
  ),
  hours: (
    <>
      <circle cx="12" cy="12" r="9.3" />
      <path className={s.mark} d="M12 6.6V12l3.8 2.2" />
    </>
  ),
  work: (
    <>
      <path d="M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z" />
      <rect x="8" y="2.5" width="8" height="5" rx="1.3" fill="white" />
      <path className={s.mark} d="M8 12h8m-8 4h5" />
    </>
  ),
  intake: (
    <>
      <rect x="3" y="4.5" width="18" height="16.5" rx="3" />
      <path d="M7 2v5m10-5v5M3 10h18" />
      <path className={s.mark} d="m9 15 2 2 4-4" />
    </>
  ),
  business: (
    <>
      <path d="M4 11v10h16V11M2 9l2-6h16l2 6c0 3-4 4-5 1.2-1 2.6-4 2.6-5 0-1 2.6-4 2.6-5 0C6 13 2 12 2 9ZM9 21v-6h5v6" />
    </>
  ),
  alarm: (
    <>
      <path d="M4 17h16l-2-3V9a6 6 0 0 0-12 0v5l-2 3Zm6 3c1 1.5 3 1.5 4 0" />
    </>
  ),
  install: (
    <>
      <rect x="5" y="2" width="14" height="20" rx="3" />
      <path d="M10 19h4M12 7v7m-3.5-3.5h7" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="13" height="13" rx="2" />
      <path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2" />
    </>
  ),
  send: (
    <>
      <path d="M12 15V2m-4 4 4-4 4 4M7 10H4v11h16V10h-3" />
    </>
  ),
  outside: (
    <>
      <path d="M10 5H4v15h15v-6M13 3h8v8m0-8-11 11" />
    </>
  ),
};

function Row({
  icon,
  name,
  value,
  href,
  onClick,
}: {
  icon: keyof typeof icons;
  name: string;
  value?: string;
  href?: string;
  onClick?: () => void;
}) {
  const children = (
    <>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {icons[icon]}
      </svg>
      <span className={s.line}>
        <span className={s.name}>{name}</span>
        {value && <span className={s.value}>{value}</span>}
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <path d="m7 4 6 6-6 6" />
        </svg>
      </span>
    </>
  );
  if (href && icon === "outside")
    return (
      <a className={s.row} href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    );
  return href ? (
    <Link href={href} className={s.row}>
      {children}
    </Link>
  ) : (
    <button type="button" className={s.row} onClick={onClick}>
      {children}
    </button>
  );
}

function todayHours(data: SettingsData) {
  const day = new Date(Date.now() + 9 * 3600000).getUTCDay() || 7;
  const hours = data.booking.businessHours.find((h) => h.dayOfWeek === day);
  if (!hours) return "미설정";
  return hours.isClosed
    ? "오늘 휴무"
    : `오늘 ${hours.openTime?.slice(0, 5)}–${hours.closeTime?.slice(0, 5)}`;
}

export default function Business() {
  return (
    <OwnerGate screenName="업체 운영">
      {({ session, source }) => (
        <Dashboard
          key={source.kind === "live" ? source.token : source.businessId}
          source={source}
          businessName={session.businessName}
        />
      )}
    </OwnerGate>
  );
}

type Panel = "고객 문의 링크" | "접수·예약 설정" | "홈 화면에 추가";

function Dashboard({
  source,
  businessName,
}: {
  source: InquirySource;
  businessName: string;
}) {
  const token = source.kind === "live" ? source.token : null;
  const { result, reload, save, expire } = useOwnerSettings(token);
  const data = result?.ok ? result.data : null;
  const areas = data?.serviceAreas;
  const region = areas?.length
    ? areas[0].regionName.trim().split(/\s+/).at(-1) +
      (areas.length > 1 ? ` 외 ${areas.length - 1}곳` : "")
    : "미설정";
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (panel) dialog.current?.showModal();
  }, [panel]);
  const settings = "/owner/settings?from=business&section=";
  return (
    <main className={`${auth.page} ${s.page}`}>
      <header>
        <h1>업체 운영</h1>
        <Link className={s.account} href="/owner/account">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="9.6" />
            <circle cx="12" cy="9.4" r="3.2" />
            <path d="M5.6 18.8q1-4.2 6.4-4.2t6.4 4.2" />
          </svg>
          내 계정
        </Link>
      </header>
      <section className={s.profile} aria-label="업체 현황">
        <div>
          <h2>{data?.business.businessName || businessName}</h2>
          {data && (
            <p className={s.status} data-paused={data.intakePaused}>
              {data.intakePaused ? "새 문의 접수 중지" : "새 문의 받는 중"}
            </p>
          )}
          <button
            className={s.share}
            onClick={() => setPanel("고객 문의 링크")}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="m10 14 4-4M9 7 7 7.4l-4 4a5.2 5.2 0 0 0 7.4 7.4l2.5-2.5M15.3 16.8l1.8-.5 3.7-3.8a5.2 5.2 0 0 0-7.4-7.4l-2.2 2.2" />
            </svg>
            고객 문의 링크
          </button>
        </div>
        <ProfilePhoto token={token} expire={expire} />
      </section>
      {token && result && !result.ok && (
        <button className={s.retry} onClick={() => void reload()}>
          설정을 불러오지 못했어요. 다시 시도
        </button>
      )}
      <section className={s.group} aria-busy={token !== null && !result}>
        <h2>출장·예약</h2>
        <Row
          icon="region"
          name="출장 지역"
          value={data ? region : undefined}
          href={settings + "regions"}
        />
        <Row
          icon="hours"
          name="영업시간"
          value={data ? todayHours(data) : undefined}
          href={settings + "hours"}
        />
        <Row
          icon="work"
          name="작업별 소요시간"
          value={
            data
              ? `${data.workTypes.filter((w) => w.isActive).length}개 작업`
              : undefined
          }
          href={settings + "work"}
        />
        <Row
          icon="intake"
          name="접수·예약 설정"
          value={
            data
              ? "자동 예약 " +
                (!data.booking.autoBookingEnabled
                  ? "꺼짐"
                  : data.intakePaused
                    ? "일시 중지"
                    : "켜짐")
              : undefined
          }
          onClick={() => setPanel("접수·예약 설정")}
        />
      </section>
      <section className={s.group}>
        <h2>기본 설정</h2>
        <Row icon="business" name="업체 정보" href={settings + "business"} />
        <Row
          icon="alarm"
          name="알림 설정"
          href="/owner/notifications/settings"
        />
        <Row
          icon="install"
          name="홈 화면에 추가"
          onClick={() => setPanel("홈 화면에 추가")}
        />
      </section>
      <OwnerTabBar current="business" />
      <dialog
        ref={dialog}
        aria-labelledby="panel-title"
        className={s.sheet}
        onCancel={(event) => {
          if (busy) event.preventDefault();
        }}
        onClose={() => setPanel(null)}
      >
        <div className={s.bar}>
          <h2 id="panel-title">{panel}</h2>
          <button
            className={s.close}
            disabled={busy}
            aria-label="닫기"
            onClick={() => dialog.current?.close()}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M5 5l14 14M5 19 19 5" />
            </svg>
          </button>
        </div>
        {panel === "홈 화면에 추가" && <InstallInstructions />}
        {panel === "고객 문의 링크" && (
          <IntakeLinkContent
            source={source}
            actions={({ link, message, copy, share }) => (
              <>
                <p>{link.businessName}의 접수 화면을 고객에게 보내세요.</p>
                <Row icon="copy" name="링크 복사" onClick={copy} />
                <Row icon="send" name="링크 공유" onClick={share} />
                <Row
                  icon="outside"
                  name="고객 접수 화면 열기"
                  href={link.url}
                />
                <p role="status">{message}</p>
                {message && <p className={s.url}>{link.url}</p>}
              </>
            )}
          />
        )}
        {panel === "접수·예약 설정" &&
          (data ? (
            <Intake
              data={data}
              busy={busy}
              onSave={async (draft) => {
                setBusy(true);
                try {
                  await save("intake", draft, data);
                  dialog.current?.close();
                  await reload();
                } finally {
                  setBusy(false);
                }
              }}
            />
          ) : (
            <p>
              {!token
                ? "실제 업체 계정으로 로그인해 주세요."
                : result
                  ? "설정을 불러오지 못했어요. 다시 시도해 주세요."
                  : "설정을 확인하고 있어요."}
            </p>
          ))}
      </dialog>
    </main>
  );
}

function Intake({
  data,
  busy,
  onSave,
}: {
  data: SettingsData;
  busy: boolean;
  onSave: (draft: SettingsData) => Promise<void>;
}) {
  const [paused, setPaused] = useState(data.intakePaused);
  const [auto, setAuto] = useState(data.booking.autoBookingEnabled);
  const [error, setError] = useState("");
  const changedIntake = paused !== data.intakePaused;
  const changedAuto = auto !== data.booking.autoBookingEnabled;
  async function submit() {
    setError("");
    try {
      await onSave({
        ...data,
        intakePaused: paused,
        booking: { ...data.booking, autoBookingEnabled: auto },
      });
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "접수 설정을 다시 확인해 주세요.",
      );
    }
  }
  return (
    <>
      <label>
        새 문의 받기
        <input
          type="checkbox"
          role="switch"
          checked={!paused}
          disabled={busy || changedAuto}
          onChange={(e) => setPaused(!e.target.checked)}
        />
      </label>
      <p>
        영업시간 밖에도 새 문의를 받아요. 꺼도 기존 상담과 확정된 예약은
        유지돼요.
      </p>
      <label>
        자동 예약
        <input
          type="checkbox"
          role="switch"
          checked={auto}
          disabled={busy || changedIntake}
          onChange={(e) => setAuto(e.target.checked)}
        />
      </label>
      <p aria-live="polite">
        {paused
          ? "새 문의 접수를 재개할 때까지 자동 예약도 쉬어요."
          : auto
            ? "자동 예약을 허용한 작업은 고객이 가능한 방문시간을 선택할 수 있어요."
            : "방문시간은 사장님이 직접 정해요."}
      </p>
      {error && <p role="alert">{error}</p>}
      <button
        className={s.confirm}
        disabled={busy || !(changedAuto || changedIntake)}
        onClick={submit}
      >
        {busy ? "저장 중…" : "저장"}
      </button>
    </>
  );
}
