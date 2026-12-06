// registry: entity definitions from specs/entity-registry.json (single source
// of truth, same file the editor reads). Whole list or one classname.
import { getEntityDef, registry } from "../../../src/lib/registry";
import type { EntityRegistry } from "../../../src/types/entities";
import { CodedError, ok, type Envelope } from "../envelope";

export function registryOp(classname: string | undefined): Envelope<unknown> {
  if (!classname) return ok((registry as EntityRegistry).entities);
  const def = getEntityDef(classname);
  if (!def) throw new CodedError("USAGE", `unknown classname "${classname}"`);
  return ok(def);
}
