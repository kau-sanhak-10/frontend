import type { Metadata } from "next";
import { NotificationSettings } from "./notification-settings";

export const metadata: Metadata = { title: "알림 설정 | 일로" };

export default async function OwnerNotificationSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  return (
    <NotificationSettings business={(await searchParams).from === "business"} />
  );
}
