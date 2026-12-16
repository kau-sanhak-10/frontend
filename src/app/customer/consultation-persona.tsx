import Image from "next/image";
import styles from "./consultation.module.css";

export function ConsultationPersona({
  handler,
  businessName,
  children,
}: {
  handler: "AI" | "OWNER" | "WAITING" | "CLOSED";
  businessName: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.persona} role="status">
      <span className={styles.avatar}>
        {handler !== "AI" ? (
          <Image
            src="/owner/common/shop-active.svg"
            width={23}
            height={23}
            alt=""
          />
        ) : (
          <Image src="/customer/deokgu.png" width={27} height={34} alt="" />
        )}
      </span>
      <div>
        <strong>
          {handler === "CLOSED"
            ? "종료된 문의"
            : handler === "OWNER"
              ? "사장님과 직접 상담 중"
              : handler === "WAITING"
                ? "사장님 답변 대기 중"
                : "덕구"}
        </strong>
        <p className={styles.caption}>
          {businessName}
          {handler === "AI" && " AI 접수 도우미"}
        </p>
      </div>

      {children}
    </div>
  );
}
