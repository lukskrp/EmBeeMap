// Simple line diff for authored game text (headless game-data-diff + future UI).
export type TextDiffOp = "same" | "add" | "remove";

export interface TextDiffLine {
  op: TextDiffOp;
  text: string;
  oldLine?: number;
  newLine?: number;
}

function splitLines(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  return normalized.split("\n");
}

/**
 * LCS-based line diff. Inputs are small game text files; produces removals
 * before additions at each change point.
 */
export function diffTextLines(before: string, after: string): TextDiffLine[] {
  const a = splitLines(before);
  const b = splitLines(after);
  const n = a.length, m = b.length;
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: TextDiffLine[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ op: "same", text: a[i], oldLine: i + 1, newLine: j + 1 });
      i++; j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ op: "remove", text: a[i], oldLine: i + 1 });
      i++;
    } else {
      out.push({ op: "add", text: b[j], newLine: j + 1 });
      j++;
    }
  }
  while (i < n) { out.push({ op: "remove", text: a[i], oldLine: i + 1 }); i++; }
  while (j < m) { out.push({ op: "add", text: b[j], newLine: j + 1 }); j++; }
  return out;
}

export function formatTextDiff(lines: TextDiffLine[]): string[] {
  return lines.map(line =>
    line.op === "add" ? `+ ${line.text}`
      : line.op === "remove" ? `- ${line.text}`
        : `  ${line.text}`);
}
