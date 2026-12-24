"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session";

export function SignOutButton({ compact = false }: { compact?: boolean }) {
  const { signOut } = useSession();
  const router = useRouter();
  const [going, setGoing] = useState(false);

  return (
    <Button
      variant={compact ? "ghost" : "outline"}
      size={compact ? "sm" : "default"}
      disabled={going}
      onClick={async () => {
        setGoing(true);
        await signOut();
        router.replace("/login");
      }}
    >
      <LogOut aria-hidden="true" />
      {going ? "Signing out…" : "Sign out"}
    </Button>
  );
}
