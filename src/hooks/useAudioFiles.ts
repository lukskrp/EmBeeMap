// Pack-on-demand for scenario audio: worldspawn.music + per-side roundover
// sounds whose pack toggle is on (default on) resolve against the asset
// index; missing entries are reported (E20), never silently dropped.
import { useEffect, useState } from "react";
import { useProject } from "../store";
import { resolveAudioFiles } from "../lib/assets";
import { scenarioAudioKeys } from "../lib/audio";
import type { PackExtra } from "../lib/pack";

export function useAudioFiles(): { files: PackExtra[]; missing: string[] } {
  const mapDoc = useProject((s) => s.mapDoc);
  const siege = useProject((s) => s.siege);
  const audioPack = useProject((s) => s.audioPack);
  const assetVersion = useProject((s) => s.assetVersion);
  const [state, setState] = useState<{ files: PackExtra[]; missing: string[] }>({ files: [], missing: [] });
  useEffect(() => {
    let live = true;
    const keys = scenarioAudioKeys(mapDoc, siege).filter((k) => audioPack[k.trim()] !== false);
    if (!keys.length) {
      setState({ files: [], missing: [] });
      return;
    }
    resolveAudioFiles(keys).then(({ files, missing }) => {
      if (live) setState({ files, missing });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapDoc, siege, audioPack, assetVersion]);
  return state;
}
