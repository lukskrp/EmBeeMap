// palette: list every droppable entity/NPC, optionally substring-filtered.
import { buildPalette } from "../../../src/lib/palette";
import { ok, type Envelope } from "../envelope";

export function paletteOp(search: string | undefined): Envelope<ReturnType<typeof buildPalette>> {
  const all = buildPalette();
  const q = (search ?? "").trim().toLowerCase();
  const list = !q
    ? all
    : all.filter((e) =>
        e.classname.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.hint.toLowerCase().includes(q));
  return ok(list);
}
