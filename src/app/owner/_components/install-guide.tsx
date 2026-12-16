import styles from "./owner-auth.module.css";

export function InstallGuide() {
  return (
    <details className={`${styles.section} ${styles.installGuide}`}>
      <summary className={styles.sectionTitle}>홈 화면에 일로 추가</summary>
      <InstallInstructions />
    </details>
  );
}

export function InstallInstructions() {
  return (
    <>
      <p>
        <strong>iPhone Safari</strong> — 공유 → 홈 화면에 추가. ‘웹 앱으로
        열기’가 보이면 켠 뒤 ‘추가’를 눌러 주세요.
      </p>
      <p>
        <strong>Android Chrome</strong> — 메뉴 → 홈 화면에 추가 → 설치.
      </p>
      <p className={styles.hint}>
        설치 메뉴가 없어도 지금 브라우저에서 계속 사용할 수 있어요. 알림 권한은
        앱 설치와 별개예요.
      </p>
    </>
  );
}
