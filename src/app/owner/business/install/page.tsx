import { InstallInstructions } from "../../_components/install-guide";
export const metadata = { title: "홈 화면에 추가 | 일로" };
export default async function InstallPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string }>;
}) {
  const { from } = await searchParams;
  return (
    <InstallInstructions
      back={
        from === "account"
          ? "/owner/account"
          : from === "notifications"
            ? "/owner/notifications/settings"
            : from === "prefs"
              ? "/owner/notifications/settings?from=business"
              : "/owner/business"
      }
    />
  );
}
