"use client";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/states";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <Empty icon="alert" title="This page could not load" action={<Button variant="primary" icon="retry" onClick={reset}>Try again</Button>}>
      Your records are safe. This is usually a short connection problem.
    </Empty>
  );
}
