import Link from "next/link";
import auth from "../_components/owner-auth.module.css";
import { Chevron } from "../_components/inquiry-icon";
import styles from "../_components/owner-inquiries.module.css";

export const metadata = { title: "운영팀 문의 | 일로" };
export default function OwnerSupport() {
  return (
    <main className={auth.page}>
      <header className={styles.detailHeader}>
        <Link
          href="/owner/login"
          aria-label="뒤로 가기"
          className={auth.backLink}
        >
          <Chevron back />
        </Link>
        <h1 className={auth.headerTitle}>운영팀 문의</h1>
      </header>
      <h2 className={auth.headerTitle}>업체 승인·연결 문의</h2>
      <p className={auth.description}>
        팀에서 안내받은 운영 담당자에게
        <br />
        업체명과 로그인 번호를 알려주세요.
        <br />
        번호 변경 요청과는 별도로 확인합니다.
      </p>
      <Link
        href="/owner/login"
        className={`${auth.button} ${auth.primary}`}
        style={{ marginTop: "auto" }}
      >
        로그인으로 돌아가기
      </Link>
    </main>
  );
}
