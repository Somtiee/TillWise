import { OnboardingForm } from "@/components/onboarding/form";
import { requireIdentity } from "@/auth/session";
import { profileOf } from "@/modules/business";

export const dynamic = "force-dynamic";

/** First-run business setup. One route; the form drives the four-step progression client-side. */
export default async function Onboarding() {
  const { userId } = await requireIdentity();
  const profile = await profileOf(userId);
  return <OnboardingForm defaultName={profile.name ? `${profile.name}'s business` : ""} email={profile.email} />;
}
