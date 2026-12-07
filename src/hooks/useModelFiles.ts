// Pack-on-demand for session-imported models: every distinct `model` field on
// point entities whose toggle is on (default on) resolves against the session
// asset index; missing entries are reported, never silently dropped.
import { useEffect, useState } from "react";
import { useProject } from "../store";
import { resolveModelFiles } from "../lib/assets";
import type { PackExtra } from "../lib/pack";

export function useModelFiles(): { files: PackExtra[]; missing: string[] } {
  const mapDoc = useProject((s) => s.mapDoc);
  const modelPack = useProject((s) => s.modelPack);
  const assetVersion = useProject((s) => s.assetVersion);
  const [state, setState] = useState<{ files: PackExtra[]; missing: string[] }>({ files: [], missing: [] });
  useEffect(() => {
    let live = true;
    const keys = new Set<string>();
    for (const e of mapDoc.entities) {
      const m = e.fields["model"];
      if (typeof m === "string" && m.trim() && modelPack[m.trim()] !== false) keys.add(m.trim());
    }
    if (!keys.size) {
      setState({ files: [], missing: [] });
      return;
    }
    resolveModelFiles([...keys]).then(({ files, missing }) => {
      if (live) setState({ files, missing });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapDoc, modelPack, assetVersion]);
  return state;
}
