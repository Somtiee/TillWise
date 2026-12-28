"use client";

import { Button } from "@/components/ui/button";

export const PrintButton = () => <Button icon="receipt" onClick={() => window.print()}>Print</Button>;
