import Image from "next/image";
import Link from "next/link";
import styles from "./entry.module.css";

const features = [
  {
    title: "AI 상담",
    viewer: "고객",
    description:
      "덕구가 고객에게 증상을 묻고 사진에서 모델명과 오류 코드를 읽어요.",
    image: "/entry/chat.png",
    alt: "덕구가 조절기 사진에서 읽은 제조사와 모델명을 고객에게 확인하는 대화",
  },
  {
    title: "자동 예약",
    viewer: "고객",
    description:
      "사장님 일정과 이동 시간을 반영해 방문 가능한 시간만 보여 드려요.",
    image: "/entry/booking.png",
    alt: "고객이 방문 가능한 시간 중 오후 2시를 선택한 화면",
  },
  {
    title: "일정 관리",
    viewer: "사장님",
    description:
      "오늘 방문할 곳과 작업 내용, 다음 현장까지의 이동 시간을 한눈에 확인하세요.",
    image: "/entry/schedule.png",
    alt: "작업을 마친 현장과 다음 방문지까지의 이동 시간이 표시된 일정표",
  },
];

export default function Home() {
  return (
    <main className={styles.home}>
      <header className={styles.bar}>
        <Image
          src="/owner/common/ilro-wordmark.svg"
          alt="일로"
          width={60}
          height={38}
        />
        <Link href="/owner/login">사장님 로그인</Link>
      </header>
      <div className={styles.hero}>
        <div className={styles.intro}>
          <div className={styles.copy}>
            <h1>
              출장업무에만 집중하세요!
              <br />
              귀찮은 일은 <span>덕구가</span> 맡을게요.
            </h1>
            <p>
              고객 상담부터 방문 예약, 일정 관리까지
              <br />
              소규모 출장업체를 위한 AI 업무 비서
            </p>
            <Link className={styles.action} href="/owner/login">
              사장님 시작하기
              <Image src="/customer/back.svg" alt="" width={20} height={20} />
            </Link>
          </div>
          <Image
            className={styles.mascot}
            src="/entry/deokgu-phone.png"
            alt=""
            width={1278}
            height={1230}
            sizes="(max-width: 740px) 82vw, 540px"
            preload
          />
        </div>
      </div>
      <section className={styles.features} aria-label="일로 기능별 화면 예시">
        {features.map(({ title, viewer, description, image, alt }) => (
          <article key={title}>
            <h2>
              {title}
              <small>{viewer} 화면 예시</small>
            </h2>
            <p>{description}</p>
            <div className={styles.example}>
              <Image
                src={image}
                alt={alt}
                fill
                sizes="(max-width: 740px) 90vw, 360px"
              />
            </div>
          </article>
        ))}
      </section>
      <footer className={styles.help}>
        <h2>고객이신가요?</h2>
        <p>업체에서 받은 전용 링크로 문의해 주세요.</p>
        <Link href="/customer">접수 방법 보기</Link>
      </footer>
    </main>
  );
}
