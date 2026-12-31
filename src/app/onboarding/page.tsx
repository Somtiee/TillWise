import { OnboardingForm } from "@/components/onboarding/form";
import { DemoOffer } from "@/components/onboarding/demo-offer";
import { Invitations } from "@/components/onboarding/invitations";
import { openInvitations } from "@/auth/invitations";
import { requireIdentity } from "@/auth/session";
import { businessesOf, profileOf } from "@/modules/business";

export const dynamic = "force-dynamic";

/** First-run business setup. One route; the form drives the four-step progression client-side. */
export default async function Onboarding() {
  const me = await requireIdentity();
  const [profile, invitations, places] = await Promise.all([profileOf(me.userId), openInvitations(me), businessesOf(me.userId)]);
  return (
    <>
      <Invitations invitations={invitations} />
      {!places.some(({ business }) => business.isDemo) && <DemoOffer />}
      <OnboardingForm defaultName={profile.name ? `${profile.name}'s business` : ""} email={profile.email} />
    </>
  );
}
