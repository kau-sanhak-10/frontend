import type { Metadata } from "next";
import { AdminPrivacy } from "./admin-privacy";

export const metadata: Metadata = {
  title: "개인정보 처리 | 운영 관리 | 일로",
};

export default function AdminPrivacyPage() {
  return <AdminPrivacy />;
}
