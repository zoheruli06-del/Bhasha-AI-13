type PositionedTextItem = {
  str: string;
  transform: number[];
  width: number;
  height: number;
  dir: string;
};

function isPositionedTextItem(value: unknown): value is PositionedTextItem {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Partial<PositionedTextItem>;
  return (
    typeof item.str === "string" &&
    Array.isArray(item.transform) &&
    typeof item.width === "number"
  );
}

export function extractOrderedPdfText(items: unknown[]): string {
  const positionedItems = items
    .filter(isPositionedTextItem)
    .map((item) => ({
      ...item,
      x: item.transform[4] ?? 0,
      y: item.transform[5] ?? 0,
      fontSize: Math.max(Math.abs(item.height), Math.abs(item.transform[3] ?? 0), 1),
    }))
    .filter((item) => item.str.trim().length > 0)
    .sort((left, right) => right.y - left.y || left.x - right.x);

  const lines: Array<{
    y: number;
    fontSize: number;
    items: typeof positionedItems;
  }> = [];

  for (const item of positionedItems) {
    const currentLine = lines.at(-1);
    const lineTolerance = Math.max(2, item.fontSize * 0.3);
    if (currentLine && Math.abs(currentLine.y - item.y) <= lineTolerance) {
      currentLine.items.push(item);
      currentLine.fontSize = Math.max(currentLine.fontSize, item.fontSize);
      currentLine.y =
        (currentLine.y * (currentLine.items.length - 1) + item.y) /
        currentLine.items.length;
    } else {
      lines.push({ y: item.y, fontSize: item.fontSize, items: [item] });
    }
  }

  const outputLines: string[] = [];
  let previousY: number | undefined;
  let previousLineHeight = 12;
  for (const line of lines) {
    const rightToLeft = line.items.some((item) => item.dir === "rtl");
    line.items.sort((left, right) =>
      rightToLeft ? right.x - left.x : left.x - right.x,
    );

    if (previousY !== undefined) {
      const verticalGap = previousY - line.y;
      if (verticalGap > Math.max(previousLineHeight * 1.65, 18)) {
        outputLines.push("");
      }
    }

    let lineText = "";
    for (let index = 0; index < line.items.length; index += 1) {
      const item = line.items[index];
      const nextItem = line.items[index + 1];
      lineText += item.str.trim();
      if (!nextItem) continue;
      const gap = rightToLeft
        ? item.x - (nextItem.x + nextItem.width)
        : nextItem.x - (item.x + item.width);
      if (gap > Math.max(1.5, line.fontSize * 0.16)) {
        lineText += " ";
      }
    }

    outputLines.push(lineText.trim());
    previousY = line.y;
    previousLineHeight = line.fontSize;
  }

  return outputLines.join("\n").trim();
}
