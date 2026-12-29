import { Allowed } from "@/components/panel/Allowed";
import { SubscriptionsAdmin } from "./SubscriptionsAdmin";

export default function Page() {
  return (
    <Allowed permission="settings.view">
      <SubscriptionsAdmin />
    </Allowed>
  );
}
