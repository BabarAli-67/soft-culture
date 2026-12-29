import { Allowed } from "@/components/panel/Allowed";
import { GiftCardsAdmin } from "./GiftCardsAdmin";

export default function Page() {
  return (
    <Allowed permission="payments.view">
      <GiftCardsAdmin />
    </Allowed>
  );
}
