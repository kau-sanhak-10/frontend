import type { InquirySummary } from "@/lib/owner-inquiries/types";
import { isSafety } from "@/lib/owner-inquiries/rules";
import styles from "./owner-inquiries.module.css";

export function InquiryIcon({ inquiry }: { inquiry: InquirySummary }) {
  const schedule =
    inquiry.ownerCheckReason === "SCHEDULE_CHANGE" ||
    !!inquiry.reservation?.changeRequest;
  return (
    <svg
      aria-hidden="true"
      className={styles.inquiryIcon}
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.65"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {isSafety(inquiry) ? (
        <g color="#bc302c">
          <path
            d="M12 1.5 21 5v6c0 5.2-3.4 9-9 11.5C6.4 20 3 16.2 3 11V5Z"
            fill="currentColor"
            stroke="none"
          />
          <path d="M12 7v5.5m0 3.6v.15" stroke="white" strokeWidth="2.15" />
        </g>
      ) : schedule ? (
        <g>
          <path d="M2 9V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v2Z" fill="#fff1d9" />
          <path d="M2 9v8a3 3 0 0 0 3 3h2.4M7 2v4m8-4v4" />
          <path
            d="M11 15h10l-3-3m3 8H11l3 3"
            stroke="#d86b00"
            strokeWidth="1.95"
          />
        </g>
      ) : inquiry.status === "RESERVED" || inquiry.status === "COMPLETED" ? (
        <g>
          <path d="M2 9V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v2Z" fill="#fff1d9" />
          <path d="M2 9v8a3 3 0 0 0 3 3h2.4M7 2v4m8-4v4" />
          <path d="m12 17 3 3 7-7" stroke="#d86b00" strokeWidth="2" />
        </g>
      ) : (
        <g>
          <path
            d="M9 18 4.3 21.3l.5-5A6 6 0 0 1 2 11V9.8c0-4 3-6.3 7-6.3h6c4.2 0 7 2.3 7 6.3v1.9c0 4-3 6.3-7 6.3z"
            fill="#fff1d9"
          />
          <path
            d="M8 11h.1m3.9 0h.1m3.9 0h.1"
            stroke="#d86b00"
            strokeWidth="2.4"
          />
        </g>
      )}
    </svg>
  );
}

export function Chevron({ back = false }: { back?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={back ? "m12.5 4-6 6 6 6" : "m7.5 4 6 6-6 6"} />
    </svg>
  );
}
