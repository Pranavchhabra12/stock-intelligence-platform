import { redirect } from "next/navigation";

// Wake-up now lives on the Status page, which wakes the API as it loads. Kept so the old link still works.
export default function WakeUpPage() {
  redirect("/status");
}
