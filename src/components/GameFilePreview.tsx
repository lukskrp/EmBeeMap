import type { FaEntry } from "../lib/gameData/format";
import type { GameFile } from "../lib/gameData/gameFile";
import type { GameAssetIndex } from "../lib/gameData/gameAssetIndex";
import ClassIconPreview from "./ClassIconPreview";
import Md3Preview from "./Md3Preview";
import ShaderPreview from "./ShaderPreview";

interface Props {
  file: GameFile;
  entry: FaEntry;
  assetIndex: GameAssetIndex | null;
  assetRoot: string;
}

/** Format-aware preview block inside the Game Data workspace. */
export default function GameFilePreview({ file, entry, assetIndex, assetRoot }: Props) {
  const format = entry.template.format.toLowerCase();
  if (format === "shader") return <ShaderPreview file={file} />;
  if (format === "mbch" || format === "scl") {
    return (
      <div>
        <ClassIconPreview file={file} entry={entry} assetIndex={assetIndex} assetRoot={assetRoot} />
        {format === "mbch" && (
          <Md3Preview file={file} entry={entry} assetIndex={assetIndex} assetRoot={assetRoot} />
        )}
      </div>
    );
  }
  return null;
}
