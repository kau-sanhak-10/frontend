import { useState } from "react";
import auth from "../../_components/owner-auth.module.css";
import work from "../../_components/owner-work.module.css";

const example = { 출장비: "20000", 작업비: "50000", 부품비: "15000" };

export function VisitFees() {
  const [fees, setFees] = useState(example);
  const [editing, setEditing] = useState<string | null>(null);
  const total = Object.values(fees).reduce(
    (sum, value) => sum + Number(value),
    0,
  );

  return (
    <section aria-labelledby="visit-fees" className={work.fees}>
      <div className={work.sectionHead}>
        <h2 id="visit-fees" className={auth.sectionTitle}>
          작업 금액 <span className={work.example}>예시</span>
        </h2>
        <output aria-label="합계">{total.toLocaleString("ko-KR")}원</output>
      </div>
      <p className={auth.hint}>아래 금액은 저장되거나 청구되지 않아요.</p>
      {Object.entries(fees).map(([label, value]) => (
        <label className={work.costRow} key={label}>
          {label}
          <input
            aria-label={label + " (원)"}
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            value={
              editing === label || !value
                ? value
                : Number(value).toLocaleString("ko-KR")
            }
            onChange={(event) => {
              const next = event.target.value.replaceAll(",", "");
              if (!/^\d{0,8}$/.test(next)) return;
              setEditing(label);
              setFees({ ...fees, [label]: next });
            }}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={() => setEditing(null)}
          />
          원
        </label>
      ))}
    </section>
  );
}
