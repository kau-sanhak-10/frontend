import type { InquirySummary } from "@/lib/owner-inquiries/types";
import { isSafety } from "@/lib/owner-inquiries/rules";
import styles from "./owner-inquiries.module.css";

export function InquiryIcon({ inquiry }: { inquiry: InquirySummary }) {
  const schedule =
    inquiry.ownerCheckReason === "SCHEDULE_CHANGE" ||
    !!inquiry.reservation?.changeRequest;
  return (
    <EventIcon
      kind={
        isSafety(inquiry)
          ? "safety"
          : schedule
            ? "change"
            : inquiry.status === "RESERVED" || inquiry.status === "COMPLETED"
              ? "confirmed"
              : "inquiry"
      }
    />
  );
}

const marks = {
  change: "M12 10v3.3l2.4 1.5",
  safety: "M12 7v5.3m0 3.7v.08",
  inquiry: "M7.6 11.4h.1m4.25 0h.1m4.25 0h.1",
  confirmed: "m7.4 12.1 3 3 6.4-6.4",
  cancel: "m8.9 8.9 6.2 6.2m0-6.2-6.2 6.2",
  add: "M12 7.5v9M7.5 12h9",
  info: "M12 11v5m0-9v.1",
};

export function EventIcon({ kind }: { kind: keyof typeof marks }) {
  return (
    <svg
      aria-hidden="true"
      className={styles.inquiryIcon}
      viewBox="0 0 24 24"
      fill={kind === "safety" ? "#b83932" : "currentColor"}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {kind === "change" ? (
        <>
          <rect x="2.5" y="4" width="19" height="18" rx="4" />
          <path stroke="currentColor" strokeWidth="2.4" d="M7.5 2.4v3m9-3v3" />
          <circle fill="white" cx="12" cy="13.3" r="6" />
        </>
      ) : kind === "safety" ? (
        <path d="M11 1.8a2.7 2.7 0 0 1 2 0l7.1 2.8c.8.3 1.2 1 1.2 2v4.1c0 5-3.2 9.3-8.5 11.5a2.2 2.2 0 0 1-1.6 0C5.9 20 2.7 15.7 2.7 10.7V6.6c0-1 .4-1.7 1.2-2Z" />
      ) : kind === "inquiry" ? (
        <path d="M12 2.7c6 0 10.5 3.6 10.5 8.7S18 20 12 20c-1.2 0-2.2-.1-3.2-.4l-4.1 2a.8.8 0 0 1-1.1-.9l.9-3.3c-1.9-1.6-3-3.5-3-6C1.5 6.3 6 2.7 12 2.7Z" />
      ) : (
        <circle cx="12" cy="12" r="10" />
      )}
      <path
        d={marks[kind]}
        fill="none"
        stroke={kind === "change" ? "currentColor" : "white"}
        strokeWidth={kind === "change" ? 1.8 : 2.2}
      />
    </svg>
  );
}

export function Chevron({ back = false }: { back?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width={back ? 22 : 16}
      height={back ? 22 : 16}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.95"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={back ? "m15 5-7 7 7 7" : "m9 5 7 7-7 7"} />
    </svg>
  );
}
