import type { Metadata } from "next";
import { AdminOperations } from "./admin-operations";

export const metadata: Metadata = { title: "운영 현황 | 일로" };

export default function OperationsPage() {
  return <AdminOperations />;
}
