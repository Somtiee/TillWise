import type { Metadata } from "next";
import { CopilotPage } from "@/components/copilot/copilot-page";
import { Page } from "@/components/shell/page";

export const metadata: Metadata = { title: "AI Copilot" };

export default function Copilot() {
  return (
    <Page>
      <CopilotPage />
    </Page>
  );
}
