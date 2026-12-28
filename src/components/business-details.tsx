"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { command } from "@/client/api";
import { EntrySheet } from "@/components/entry/parts";
import { useSubmit } from "@/components/entry/use-entry";
import { useUi } from "@/components/shell/ui-state";
import { Button } from "@/components/ui/button";
import { CONTROL, TextField } from "@/components/ui/field";

export interface BusinessDetails { name: string; address: string | null; phone: string | null; email: string | null; taxNumber: string | null; logoUrl: string | null }

const LONGEST = 640;

/** Shrinks a photo to what a page needs, in the browser, and gives it back as a PNG so a see-through logo stays that way. */
async function shrink(file: File): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => { throw new Error("That picture could not be opened. Use a PNG or JPEG."); });
  for (let longest = LONGEST; longest >= 160; longest /= 2) {
    const scale = Math.min(1, longest / Math.max(picture.width, picture.height));
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(picture.width * scale)), height: Math.max(1, Math.round(picture.height * scale)) });
    canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    const image = canvas.toDataURL("image/png").split(",")[1]!;
    if (image.length < 390_000) return image;
  }
  throw new Error("That picture is too detailed for a logo. Try a simpler one.");
}

/** What is printed at the top of every invoice, receipt and report. */
export function BusinessCard({ details }: { details: BusinessDetails }) {
  const { session } = useUi();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  async function setLogo(file: File | null) {
    setBusy(true);
    try {
      await command("set_business_logo", { image: file && (await shrink(file)) }, crypto.randomUUID());
      toast.success(file ? "Logo saved" : "Logo removed");
      router.refresh();
    } catch (failure) {
      toast.error((failure as Error).message);
    } finally {
      setBusy(false);
      if (picker.current) picker.current.value = "";
    }
  }
  const lines = [details.address, details.phone, details.email, details.taxNumber && `Tax number ${details.taxNumber}`].filter(Boolean);
  return (
    <div>
      <p className="mb-3 text-muted">This is printed on your invoices, receipts, orders and reports.</p>
      <div className="scheme-light mb-4 flex items-center gap-4 rounded-control border border-line bg-paper p-4 text-paper-ink">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {details.logoUrl && <img src={details.logoUrl} alt="Your logo" className="max-h-16 max-w-28 shrink-0 object-contain" />}
        <span className="min-w-0"><span className="block font-bold break-words">{details.name}</span>{lines.map((line) => <span key={line} className="block text-sm break-words whitespace-pre-line text-paper-muted">{line}</span>)}{!lines.length && <span className="block text-sm text-paper-muted">No address or contact details yet</span>}</span>
      </div>
      {session.isOwner && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => { setRound(round + 1); setOpen(true); }}>Edit details</Button>
          <Button size="sm" busy={busy} onClick={() => picker.current?.click()}>{details.logoUrl ? "Change logo" : "Add a logo"}</Button>
          {details.logoUrl && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setLogo(null)}>Remove logo</Button>}
          <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Logo picture" className="sr-only" tabIndex={-1} onChange={(event) => event.target.files?.[0] && setLogo(event.target.files[0])} />
        </div>
      )}
      {round > 0 && <Form key={round} details={details} open={open} close={() => setOpen(false)} />}
    </div>
  );
}

function Form({ details, open, close }: { details: BusinessDetails; open: boolean; close: () => void }) {
  const first = { name: details.name, address: details.address ?? "", phone: details.phone ?? "", email: details.email ?? "", taxNumber: details.taxNumber ?? "" };
  const [form, setForm] = useState(first);
  const { submit, busy, error } = useSubmit("update_business_details", close);
  const changes = Object.fromEntries(Object.entries(form).filter(([name, value]) => value.trim() !== first[name as keyof typeof first]));
  const field = (name: keyof typeof first) => ({ value: form[name], onChange: (event: { target: { value: string } }) => setForm({ ...form, [name]: event.target.value }) });
  return (
    <EntrySheet open={open} close={close} title="Business details" submitLabel="Save" busy={busy} error={error} disabled={!Object.keys(changes).length} onSubmit={() => submit(changes)}>
      <TextField label="Business name" required maxLength={120} {...field("name")} />
      <label className="block"><span className="mb-1.5 block text-sm font-semibold">Address</span><textarea rows={3} maxLength={300} {...field("address")} className={`${CONTROL} h-auto! py-2.5`} /></label>
      <TextField label="Phone" type="tel" maxLength={40} {...field("phone")} />
      <TextField label="Email" type="email" maxLength={200} {...field("email")} />
      <TextField label="Tax number" maxLength={60} hint="Only if your business has one" {...field("taxNumber")} />
      <p className="text-sm text-muted">Papers you already made keep the details they were made with.</p>
    </EntrySheet>
  );
}
