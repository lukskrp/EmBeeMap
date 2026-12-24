import { useMemo } from "react";
import { useProject } from "../store";
import { usePresetFiles } from "./usePresetFiles";
import { useModelFiles } from "./useModelFiles";
import { useAudioFiles } from "./useAudioFiles";
import { buildPack, type PackBuild } from "../lib/pack";

/** Single pack computation shared by the Pack panel and the workflow checklist. */
export function usePackBuild(): { build: PackBuild; totalBytes: number } {
  const mapDoc = useProject((s) => s.mapDoc);
  const siege = useProject((s) => s.siege);
  const teamConfigs = useProject((s) => s.teamConfigs);
  const gameFiles = useProject((s) => s.gameFiles);
  const icarusScripts = useProject((s) => s.icarusScripts);
  const generatedSkies = useProject((s) => s.generatedSkies);
  const packJob = useProject((s) => s.packJob);
  const { files: presetFiles } = usePresetFiles();
  const { files: modelFiles } = useModelFiles();
  const { files: audioFiles } = useAudioFiles();
  const { includeMapSource, bsp, extras, arenaType, fraglimit } = packJob;
  const arenaLongName = packJob.longName;
  return useMemo(() => {
    const build = buildPack(mapDoc, siege, teamConfigs, {
      includeMapSource, bsp, extras, arenaLongName,
      arenaType, arenaFraglimit: fraglimit === "" ? undefined : Number(fraglimit),
      icarus: icarusScripts, presetFiles, modelFiles, audioFiles, generatedSkies,
      gameFiles,
    });
    return { build, totalBytes: build.manifest.reduce((a, m) => a + m.bytes, 0) };
  }, [mapDoc, siege, teamConfigs, gameFiles, icarusScripts, generatedSkies, includeMapSource, bsp, extras, arenaLongName, arenaType, fraglimit, presetFiles, modelFiles, audioFiles]);
}
