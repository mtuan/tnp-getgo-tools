import { useState } from "react";
import { LogOut } from "lucide-react";
import * as ui from "../../../shared/ui";
import { SignOutDialog } from "./SignOutDialog";

export function AccountSignOutButton({ label, onSignOut }: { label: string; onSignOut(): Promise<void> }) {
  const [confirming, setConfirming] = useState(false);
  return <>
    <ui.Button icon={<LogOut />} onClick={() => setConfirming(true)}>{label}</ui.Button>
    {confirming && <SignOutDialog onClose={() => setConfirming(false)} onConfirm={onSignOut} />}
  </>;
}
