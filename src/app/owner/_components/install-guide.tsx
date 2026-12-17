"use client";
import { useState } from "react";
import Image from "next/image";
import { DetailHeader, Icon } from "../business/controls";
import ui from "../settings/settings.module.css";
import s from "../business/business.module.css";
import styles from "./owner-auth.module.css";

export function InstallGuide() {
  return (
    <details className={`${styles.section} ${styles.installGuide}`}>
      <summary className={styles.sectionTitle}>홈 화면에 일로 추가</summary>
      <InstallInstructions />
    </details>
  );
}

const steps = {
  안드로이드: [
    ["Chrome에서 일로를 열어 주세요.", "outside"],
    ["오른쪽 위 메뉴를 누르세요.", "more"],
    ["홈 화면에 추가를 선택하세요.", "install"],
    ["설치 또는 추가를 누르면 돼요.", "check"],
  ],
  아이폰: [
    ["Safari에서 일로를 열어 주세요.", "outside"],
    ["공유 버튼을 누르세요.", "send"],
    ["홈 화면에 추가를 선택하세요.", "install"],
    ["‘웹 앱으로 열기’가 보이면 켜고 추가를 누르세요.", "check"],
  ],
} as const;
export function InstallInstructions({ back }: { back?: string }) {
  const [device, setDevice] = useState<keyof typeof steps>("안드로이드");
  const content = (
    <>
      <div className={ui.tabs}>
        {(["안드로이드", "아이폰"] as const).map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={device === item}
            onClick={() => setDevice(item)}
          >
            {item}
          </button>
        ))}
      </div>
      <ol className={ui.steps}>
        {steps[device].map(([text, icon], i) => (
          <li key={text}>
            <span>{i + 1}</span>
            {text}
            <Icon name={icon} />
          </li>
        ))}
      </ol>
      <p className={ui.hint}>
        <Icon name="info" />
        설치하지 않아도 브라우저에서 이용할 수 있어요. 알림 권한은 앱 설치와
        별개예요.
      </p>
    </>
  );
  if (!back) return content;
  return (
    <main className={`${styles.page} ${s.page} ${ui.page}`}>
      <DetailHeader title="홈 화면에 추가" href={back} backLabel="뒤로 가기" />
      <div className={ui.install}>
        <Image src="/icons/icon-192.png" width={74} height={74} alt="" />
        일로
      </div>
      {content}
    </main>
  );
}
