import { useEffect, useState } from "react";
import { useProject } from "../store";
import { resolvePresetFiles, BUILTIN_PACK_TEXTURES } from "../lib/assets";
import type { PackExtra } from "../lib/pack";

/** Resolve auto-pack preset textures against the asset index (re-runs on preset/scan changes). */
export function usePresetFiles(): { files: PackExtra[]; missing: string[] } {
  const presets = useProject((s) => s.presets);
  const assetVersion = useProject((s) => s.assetVersion);
  const [state, setState] = useState<{ files: PackExtra[]; missing: string[] }>({ files: [], missing: [] });
  useEffect(() => {
    let live = true;
    const textures = [
      ...new Set([
        ...presets.filter((p) => p.autoPack).flatMap((p) => p.textures),
        ...BUILTIN_PACK_TEXTURES,
      ]),
    ];
    resolvePresetFiles(textures).then(({ files, missing }) => {
      if (live) setState({ files, missing });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presets, assetVersion]);
  return state;
}
