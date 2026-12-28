"use client";

import { useState } from "react";
import { toast } from "sonner";
import { command } from "@/client/api";
import { Icon } from "@/components/icons";
import { type ProductDetails, useUi } from "@/components/shell/ui-state";
import { Button } from "@/components/ui/button";
import { AmountField, SelectField, TextField } from "@/components/ui/field";
import { Check, type EntryProps, EntrySheet, More, Notice } from "./parts";
import { useList, useSubmit } from "./use-entry";

const SIDE = 640;

/** Shrinks a photo in the browser. A phone picture is several megabytes; a catalogue needs a few dozen kilobytes. */
async function shrink(file: File): Promise<string> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error("That file is not a picture this browser can read. Use a JPEG or PNG");
  });
  const scale = Math.min(1, SIDE / Math.max(image.width, image.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  const brush = canvas.getContext("2d")!;
  brush.fillStyle = "white";
  brush.fillRect(0, 0, canvas.width, canvas.height);
  brush.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.82);
}

/** Adds a product, or changes one. A change sends only the fields that are different. */
export function ProductForm({ product, ...props }: EntryProps & { product?: ProductDetails }) {
  const { session } = useUi();
  const categories = useList<{ id: string; name: string }>("list_product_categories");
  const before = {
    name: product?.name ?? "",
    unit: product?.unit ?? "",
    salePrice: product?.salePrice ?? "",
    costPrice: product?.costPrice ?? "",
    reorderLevel: product?.reorderLevel ?? "",
    sku: product?.sku ?? "",
    barcode: product?.barcode ?? "",
    description: product?.description ?? "",
  };
  const [fields, setFields] = useState(before);
  const [openingStock, setOpeningStock] = useState("");
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "");
  const [newCategory, setNewCategory] = useState("");
  /** Unset means untouched, and null means take the picture away. */
  const [picture, setPicture] = useState<string | null>();
  const [another, setAnother] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (name: keyof typeof before) => (value: string) => setFields((current) => ({ ...current, [name]: value }));
  const typed = (name: keyof typeof before) => ({ value: fields[name], onChange: (event: React.ChangeEvent<HTMLInputElement>) => set(name)(event.target.value) });

  const finish = async (result?: { productId: string }) => {
    if (picture !== undefined && result) {
      await command("set_product_image", { productId: result.productId, image: picture?.split(",")[1] ?? null }, crypto.randomUUID()).catch((failure: Error) =>
        toast.error("The product was saved without its picture", { description: failure.message }),
      );
    }
    if (!another) return props.close();
    setFields({ ...before, unit: fields.unit });
    setOpeningStock("");
    setPicture(undefined);
  };
  const { submit, busy, error } = useSubmit(product ? "update_product" : "create_product", finish);
  const onlyPicture = useSubmit("set_product_image", props.close);

  async function send() {
    setProblem(null);
    let category = categoryId;
    try {
      if (categoryId === "new") {
        const outcome = await command("save_product_category", { name: newCategory }, crypto.randomUUID());
        category = outcome.status === "executed" ? (outcome.result as { categoryId: string }).categoryId : "";
        categories.rows?.push({ id: category, name: newCategory });
        setCategoryId(category);
      }
    } catch (failure) {
      return setProblem((failure as Error).message);
    }
    if (!product) {
      const { unit, reorderLevel, sku, barcode, description, ...needed } = fields;
      return submit({
        ...needed,
        unit: unit || undefined,
        reorderLevel: reorderLevel || undefined,
        sku: sku || undefined,
        barcode: barcode || undefined,
        description: description || undefined,
        openingStock: openingStock || undefined,
        categoryId: category || undefined,
      });
    }
    const changed = Object.fromEntries(Object.entries(fields).filter(([name, value]) => value !== before[name as keyof typeof before]));
    if (category !== (product.categoryId ?? "")) Object.assign(changed, { categoryId: category || null });
    if (!Object.keys(changed).length && picture !== undefined) return onlyPicture.submit({ productId: product.id, image: picture?.split(",")[1] ?? null });
    return submit({ productId: product.id, ...changed });
  }

  const shown = picture === undefined ? (product?.imageId ? `/api/products/images/${product.imageId}` : null) : picture;
  return (
    <EntrySheet {...props} title={product ? `Edit ${product.name}` : "Add a product"} submitLabel={product ? "Save changes" : "Add product"} busy={busy || onlyPicture.busy} error={problem ?? error ?? onlyPicture.error} onSubmit={send}>
      <div className="flex items-start gap-4">
        <label className="press group relative flex size-20 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-card border border-dashed border-line-strong bg-sunken text-xs text-muted hover:text-ink has-focus-visible:outline-2 has-focus-visible:outline-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {shown ? <img src={shown} alt="" className="absolute inset-0 size-full object-cover" /> : <><Icon name="image" />Picture</>}
          <input
            type="file"
            accept="image/*"
            aria-label={shown ? "Change the picture" : "Add a picture"}
            className="absolute inset-0 cursor-pointer opacity-0"
            onChange={async (event) => {
              const [file] = event.target.files ?? [];
              if (!file) return;
              setProblem(null);
              await shrink(file).then(setPicture, (failure: Error) => setProblem(failure.message));
            }}
          />
        </label>
        <div className="min-w-0 flex-1">
          <TextField label="Name" {...typed("name")} required maxLength={120} placeholder="Rice 50kg" autoComplete="off" />
          {shown && <Button size="sm" variant="ghost" className="mt-1 -ml-3" onClick={() => setPicture(null)}>Remove picture</Button>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <AmountField label={`Sells at (${session.currency})`} value={fields.salePrice} onValue={set("salePrice")} required />
        <AmountField label={`Costs you (${session.currency})`} value={fields.costPrice} onValue={set("costPrice")} required hint={product ? "Average of what is on the shelf" : undefined} />
      </div>
      <div className={`grid gap-3 ${product ? "grid-cols-2" : "grid-cols-3"}`}>
        <TextField label="Unit" {...typed("unit")} placeholder="bag" maxLength={20} required={!!product} />
        {!product && <AmountField label="In stock" value={openingStock} onValue={setOpeningStock} placeholder="0" />}
        <AmountField label="Reorder at" value={fields.reorderLevel} onValue={set("reorderLevel")} placeholder="0" required={!!product} />
      </div>
      <SelectField label="Category" value={categoryId} onChange={(event) => setCategoryId(event.target.value)}>
        <option value="">None</option>
        {categories.rows?.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
        <option value="new">Add a new category…</option>
      </SelectField>
      {categoryId === "new" && <TextField label="New category" value={newCategory} onChange={(event) => setNewCategory(event.target.value)} required maxLength={60} autoFocus autoComplete="off" />}
      <More label="Code, barcode and description" open={Boolean(product?.sku || product?.barcode || product?.description)}>
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Your code" {...typed("sku")} placeholder="GR-01" maxLength={60} autoComplete="off" />
          <TextField label="Barcode" {...typed("barcode")} inputMode="numeric" maxLength={60} autoComplete="off" onKeyDown={(event) => event.key === "Enter" && event.preventDefault()} />
        </div>
        <TextField label="Description" {...typed("description")} maxLength={1000} autoComplete="off" />
      </More>
      {!product && <Check checked={another} onChange={setAnother}>Keep this open to add another</Check>}
      {product && fields.costPrice !== before.costPrice && (
        <Notice tone={session.isOwner ? "warn" : "brand"}>{session.isOwner ? "This revalues what is on the shelf now. Past sales keep the cost they had." : "A changed cost waits for the owner's approval."}</Notice>
      )}
    </EntrySheet>
  );
}
