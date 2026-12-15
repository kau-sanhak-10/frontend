import Image from "next/image";
import Link from "next/link";
import styles from "./owner-inquiries.module.css";

type TabKey = "today" | "inquiries" | "schedule" | "business";

const TABS: { key: TabKey; label: string; href: string }[] = [
  { key: "today", label: "오늘", href: "/owner" },
  { key: "inquiries", label: "접수", href: "/owner/inquiries" },
  { key: "schedule", label: "일정", href: "/owner/schedule" },
  { key: "business", label: "업체", href: "/owner/business" },
];
// 피그마 Mobile / Navigation 아이콘. 선택된 탭만 주황색 아이콘을 씁니다.
const ICONS: Record<TabKey, { normal: string; active: string }> = {
  today: {
    normal: "/owner/schedule/home.svg",
    active: "/owner/common/home-active.svg",
  },
  inquiries: {
    normal: "/owner/schedule/inbox.svg",
    active: "/owner/common/inbox-active.svg",
  },
  schedule: {
    normal: "/owner/schedule/calendar.svg",
    active: "/owner/schedule/calendar-active.svg",
  },
  business: {
    normal: "/owner/schedule/shop.svg",
    active: "/owner/common/shop-active.svg",
  },
};

function TabIcon({ tab, current }: { tab: TabKey; current?: TabKey }) {
  const icon = ICONS[tab];
  return (
    <Image
      src={tab === current ? icon.active : icon.normal}
      width={22}
      height={22}
      alt=""
    />
  );
}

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
          <TabIcon tab={tab.key} current={current} />
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
