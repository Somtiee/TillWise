import { OnboardingForm } from "@/components/onboarding/form";
import { Invitations } from "@/components/onboarding/invitations";
import { openInvitations } from "@/auth/invitations";
import { requireIdentity } from "@/auth/session";
import { profileOf } from "@/modules/business";

export const dynamic = "force-dynamic";

/** First-run business setup. One route; the form drives the four-step progression client-side. */
export default async function Onboarding() {
  const me = await requireIdentity();
  const [profile, invitations] = await Promise.all([profileOf(me.userId), openInvitations(me)]);
  return (
    <>
      <Invitations invitations={invitations} />
      <OnboardingForm defaultName={profile.name ? `${profile.name}'s business` : ""} email={profile.email} />
    </>
  );
}
