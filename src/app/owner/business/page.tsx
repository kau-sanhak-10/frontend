"use client";

import Link from "next/link";
import type { InquirySource } from "@/lib/owner-inquiries/source";
import type { SettingsData } from "@/lib/owner-settings";
import { OwnerGate } from "../_components/owner-gate";
import { OwnerTabBar } from "../_components/owner-tab-bar";
import { useOwnerSettings } from "../settings/owner-settings";
import ProfilePhoto from "./profile-photo";
import auth from "../_components/owner-auth.module.css";
import s from "./business.module.css";

import { Row } from "./controls";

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

function Dashboard({
  source,
  businessName,
}: {
  source: InquirySource;
  businessName: string;
}) {
  const token = source.kind === "live" ? source.token : null;
  const { result, reload, expire } = useOwnerSettings(token);
  const data = result?.ok ? result.data : null;
  const areas = data?.serviceAreas;
  const region = areas?.length
    ? areas[0].regionName.trim().split(/\s+/).at(-1) +
      (areas.length > 1 ? ` 외 ${areas.length - 1}곳` : "")
    : "미설정";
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
          <Link className={s.share} href="/owner/link?from=business">
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="m10 14 4-4M9 7 7 7.4l-4 4a5.2 5.2 0 0 0 7.4 7.4l2.5-2.5M15.3 16.8l1.8-.5 3.7-3.8a5.2 5.2 0 0 0-7.4-7.4l-2.2 2.2" />
            </svg>
            고객 문의 링크
          </Link>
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
          href={settings + "intake"}
        />
      </section>
      <section className={s.group}>
        <h2>기본 설정</h2>
        <Row icon="business" name="업체 정보" href={settings + "business"} />
        <Row
          icon="alarm"
          name="알림 설정"
          href="/owner/notifications/settings?from=business"
        />
        <Row
          icon="install"
          name="홈 화면에 추가"
          href="/owner/business/install"
        />
      </section>
      <OwnerTabBar current="business" />
    </main>
  );
}
