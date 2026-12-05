import type { Metadata } from "next";
import { TwoFaView } from "./two-fa-view";

export const metadata: Metadata = {
  title: "Winter 2FA - TOTP",
  description:
    "Isi Secret Key 2FA dari Google untuk Gmail yang akan disetor. Kode OTP live dihitung di browser Anda.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function TwoFaPage() {
  return <TwoFaView />;
}
