"use client";

import Image from "next/image";
import Link from "next/link";
import { OwnerGate } from "../_components/owner-gate";
import { OwnerTabBar } from "../_components/owner-tab-bar";
import auth from "../_components/owner-auth.module.css";
import styles from "../_components/owner-inquiries.module.css";

const groups = [
  {
    title: "출장 업무",
    items: [
      [
        "schedule/pin",
        "업체 정보·출장 지역",
        "업체 정보와 서비스 지역 관리",
        "settings",
      ],
      [
        "schedule/calendar",
        "영업시간·예약 기준",
        "요일별 시간과 휴무 설정",
        "settings?section=hours",
      ],
      ["common/link", "고객 문의 링크", "접수 링크 확인·공유", "link"],
    ],
  },
  {
    title: "사용 설정",
    items: [
      [
        "common/bell",
        "알림·홈 화면 설치",
        "이 기기 알림 설정",
        "notifications/settings",
      ],
      ["common/shield", "내 계정", "연락처·로그인 정보", "account"],
    ],
  },
] as const;

export default function Business() {
  return (
    <OwnerGate screenName="업체 운영">
      {({ session }) => (
        <main
          className={`${auth.page} ${styles.withTabBar} ${styles.homePage}`}
        >
          <header className={styles.appBar}>
            <h1 className={auth.headerTitle}>업체 운영</h1>
          </header>
          <div className={styles.businessCard}>
            <Image
              src="/owner/common/deokgu-intake.png"
              width={50}
              height={70}
              alt=""
            />
            <div>
              <strong>{session.businessName}</strong>
              <span className={styles.cardTime}>
                사장님 계정 · 정상 이용 중
              </span>
            </div>
          </div>
          {groups.map((group) => (
            <section key={group.title}>
              <h2 className={styles.homeSectionTitle}>{group.title}</h2>
              {group.items.map(([icon, label, description, path]) => (
                <Link
                  key={path}
                  className={styles.menuRow}
                  href={`/owner/${path}`}
                  aria-label={label}
                >
                  <Image
                    src={`/owner/${icon}.svg`}
                    width={22}
                    height={22}
                    alt=""
                  />
                  <span>
                    {label}
                    <span className={styles.cardTime}>{description}</span>
                  </span>
                  <Image
                    src="/owner/common/next-18.svg"
                    width={18}
                    height={18}
                    alt=""
                  />
                </Link>
              ))}
            </section>
          ))}
          <OwnerTabBar current="business" />
        </main>
      )}
    </OwnerGate>
  );
}
