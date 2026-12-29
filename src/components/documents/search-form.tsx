"use client";

import { Button } from "@/components/ui/button";
import { CONTROL } from "@/components/ui/field";
import { CATEGORIES } from "@/documents/categories";

/** A plain form, so the question is in the address and can be gone back to. */
export function SearchForm({ question, category }: { question: string; category?: string }) {
  return (
    <form action="/documents/search" className="mb-4 flex flex-wrap gap-2">
      <input type="search" name="q" key={question} defaultValue={question} minLength={2} maxLength={500} required aria-label="What are you looking for?" placeholder="Which document mentions the delivery fee?" className={`${CONTROL} flex-1 basis-72`} />
      <select name="category" key={category} defaultValue={category ?? ""} aria-label="Kind of document" className={`${CONTROL} w-auto! flex-1 basis-32 @2xl:flex-none`}>
        <option value="">Every kind</option>
        {CATEGORIES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select>
      <Button type="submit" variant="primary" icon="search">Search</Button>
    </form>
  );
}
