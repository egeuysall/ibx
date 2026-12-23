"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, useComboboxAnchor } from "@/components/ui/combobox";
import { InputGroupAddon } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { dateKey } from "@/lib/calendar";
import { cn } from "@/lib/utils";

/** `hint` is the second line that tells two similar names apart, such as a folder or a due date. */
export type Option = { id: string; label: string; hint?: string; dot?: string };

const MAX_SHOWN = 50;

/** Every typed word has to appear somewhere in the name or the hint. */
const matches = (option: Option, query: string) => {
  const text = `${option.label} ${option.hint ?? ""}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word));
};

function Options() {
  return <ComboboxList>{(option: Option) => <ComboboxItem key={option.id} value={option}>
    {option.dot && <span aria-hidden className={cn("size-3 shrink-0 rounded-full", option.dot)} />}
    <span className="flex min-w-0 flex-col">
      <span className="truncate">{option.label}</span>
      {option.hint && <span className="truncate text-[11px] text-muted-foreground">{option.hint}</span>}
    </span>
  </ComboboxItem>}</ComboboxList>;
}

export function SelectBox({ label, options, value, onChange, className }: {
  label: string; options: Option[]; value: string | null; onChange: (id: string) => void; className?: string;
}) {
  const anchor = useComboboxAnchor();
  const selected = options.find((option) => option.id === value) ?? null;
  return <div ref={anchor} className={cn("min-w-0", className)}>
    <Combobox items={options} value={selected} filter={matches} limit={selected ? undefined : MAX_SHOWN} autoHighlight
      itemToStringLabel={(option: Option) => option.label} isItemEqualToValue={(a: Option, b: Option) => a.id === b.id}
      onValueChange={(option: Option | null) => { if (option) onChange(option.id); }}>
      <ComboboxInput aria-label={label} placeholder={label} className="h-8 w-full border border-border bg-background" onFocus={(event) => event.target.select()}>
        {selected?.dot && <InputGroupAddon align="inline-start"><span aria-hidden className={cn("size-3 rounded-full", selected.dot)} /></InputGroupAddon>}
      </ComboboxInput>
      <ComboboxContent anchor={anchor} className="border border-border"><ComboboxEmpty>Nothing found.</ComboboxEmpty><Options /></ComboboxContent>
    </Combobox>
  </div>;
}

/** Search and tick several; the list stays open between picks. */
export function ReferenceBox({ label, options, values, onChange }: {
  label: string; options: Option[]; values: string[]; onChange: (ids: string[]) => void;
}) {
  const anchor = useComboboxAnchor();
  const [query, setQuery] = useState("");
  const selected = options.filter((option) => values.includes(option.id));
  const total = options.filter((option) => matches(option, query)).length;
  return <div ref={anchor} className="min-w-0">
    <Combobox multiple items={options} value={selected} filter={matches} limit={MAX_SHOWN} autoHighlight
      inputValue={query} onInputValueChange={setQuery}
      itemToStringLabel={(option: Option) => option.label} isItemEqualToValue={(a: Option, b: Option) => a.id === b.id}
      onValueChange={(next: Option[], details) => {
        // Escape on a closed list would otherwise drop every reference.
        if (details.reason === "escape-key") return;
        // References that are not in the loaded options are kept as they are.
        const unknown = values.filter((id) => !options.some((option) => option.id === id));
        onChange([...unknown, ...next.map((option) => option.id)].slice(0, 20));
      }}>
      <ComboboxInput aria-label={label} placeholder={label} className="h-8 w-full border border-border bg-background" />
      <ComboboxContent anchor={anchor} className="border border-border">
        <ComboboxEmpty>Nothing found.</ComboboxEmpty><Options />
        {total > MAX_SHOWN && <p className="border-t border-border px-2 py-1 text-[11px] text-muted-foreground">showing {MAX_SHOWN} of {total}, type to narrow</p>}
      </ComboboxContent>
    </Combobox>
  </div>;
}

export function DateBox({ label, value, onChange }: { label: string; value: string; onChange: (key: string) => void }) {
  const [open, setOpen] = useState(false);
  const date = new Date(`${value}T00:00:00`);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={<Button type="button" variant="outline" aria-label={label} className="h-8 min-w-0 justify-start font-normal" />}>
      {date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).toLowerCase()}
    </PopoverTrigger>
    <PopoverContent className="w-auto p-0">
      <Calendar mode="single" selected={date} defaultMonth={date} onSelect={(next) => { if (next) { onChange(dateKey(next.getTime())); setOpen(false); } }} />
    </PopoverContent>
  </Popover>;
}

const timeOption = (id: string): Option => {
  const [hour, minute] = id.split(":").map(Number);
  return { id, label: `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}` };
};
const QUARTERS = Array.from({ length: 96 }, (_, index) => `${String(Math.floor(index / 4)).padStart(2, "0")}:${String(index % 4 * 15).padStart(2, "0")}`);

export function TimeBox({ label, value, onChange, className = "w-32" }: { label: string; value: string; onChange: (time: string) => void; className?: string }) {
  const ids = QUARTERS.includes(value) ? QUARTERS : [...QUARTERS, value].sort();
  return <SelectBox label={label} options={ids.map(timeOption)} value={value} onChange={onChange} className={className} />;
}
