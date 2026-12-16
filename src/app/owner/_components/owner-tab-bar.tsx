import Link from "next/link";
import styles from "./owner-inquiries.module.css";

type TabKey = "today" | "inquiries" | "schedule" | "business";

const TABS: { key: TabKey; label: string; href: string }[] = [
  { key: "today", label: "오늘", href: "/owner" },
  { key: "inquiries", label: "접수", href: "/owner/inquiries" },
  { key: "schedule", label: "일정", href: "/owner/schedule" },
  { key: "business", label: "업체", href: "/owner/business" },
];
const ICONS: Record<TabKey, string> = {
  today:
    "M3 10.7a2 2 0 0 1 .8-1.6l7-5.7a2 2 0 0 1 2.4 0l7 5.7a2 2 0 0 1 .8 1.6V19a2 2 0 0 1-2 2h-4.2v-6.5H9.2V21H5a2 2 0 0 1-2-2Z",
  inquiries:
    "M3 10.5 5.2 5a2 2 0 0 1 1.9-1.3h9.8A2 2 0 0 1 18.8 5L21 10.5V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM3 11h5l1.6 3h4.8l1.6-3h5",
  schedule:
    "M6 4.5h12a3 3 0 0 1 3 3V18a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7.5a3 3 0 0 1 3-3ZM8 2.5v4m8-4v4M3 10h18",
  business:
    "M4 12v7a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-7M2.25 9 4.3 4.6A1.7 1.7 0 0 1 5.85 3.5h12.3c.7 0 1.3.4 1.55 1.1L21.75 9a3.25 3.25 0 0 1-6.5 0 3.25 3.25 0 0 1-6.5 0 3.25 3.25 0 0 1-6.5 0ZM10 20v-5h4v5",
};

/** 사장님 화면 아래 탭 (피그마 Mobile / Navigation) */
export function OwnerTabBar({ current }: { current?: TabKey }) {
  return (
    <nav className={styles.tabBar} aria-label="사장님 메뉴">
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          className={styles.tabBarItem}
          aria-current={tab.key === current ? "page" : undefined}
        >
          <svg
            aria-hidden="true"
            width="23"
            height="23"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={ICONS[tab.key]} />
          </svg>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
