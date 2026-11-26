import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { PNG } from "pngjs";

type Bounds = [left: number, top: number, right: number, bottom: number];
type Size = { width: number; height: number };
type Raster = Size & { data: Buffer };
type PageInterior = { name: string; left: number; top: number; right: number; bottom: number };
type ApprovedChange = { request: string; effect: string; regions: Bounds[] };
type Baseline = {
  reference: string;
  sha256: string;
  pageInteriors: PageInterior[];
  approvedChanges: Record<string, ApprovedChange>;
  regions: Record<string, Bounds>;
};

const HIGHLIGHT = [0xed, 0x34, 0x80];

function clip([left, top, right, bottom]: Bounds, { width, height }: Size): Bounds {
  return [Math.max(0, left), Math.max(0, top), Math.min(width, right), Math.min(height, bottom)];
}

function exclude(mask: Uint8Array, size: Size, bounds: Bounds) {
  const [left, top, right, bottom] = clip(bounds, size);
  for (let row = top; row < bottom; row++) {
    const offset = row * size.width;
    mask.fill(0, offset + left, offset + right);
  }
}

function comparePixels(reference: Raster, actual: Raster, mask: Uint8Array) {
  const { width, height } = reference;
  const difference = new PNG({ width, height });
  const overlay = new PNG({ width, height });
  overlay.data.set(reference.data);

  for (let pixel = 0; pixel < mask.length; pixel++) {
    const offset = pixel * 4;
    difference.data[offset + 3] = 255;
    overlay.data[offset + 3] = 255;
    if (!mask[pixel]) continue;

    let changed = false;
    for (let channel = offset; channel < offset + 3; channel++) {
      const delta = Math.abs(reference.data[channel] - actual.data[channel]);
      difference.data[channel] = delta;
      changed ||= delta !== 0;
    }
    if (changed) overlay.data.set(HIGHLIGHT, offset);
  }

  return { difference, overlay };
}

function measure(difference: Raster, mask: Uint8Array, bounds?: Bounds) {
  const { width, height, data } = difference;
  const [left, top, right, bottom] = clip(bounds ?? [0, 0, width, height], difference);
  let comparedPixels = 0;
  let differentPixels = 0;
  let channelError = 0;
  for (let row = top; row < bottom; row++) {
    for (let column = left; column < right; column++) {
      const pixel = row * width + column;
      if (!mask[pixel]) continue;
      const offset = pixel * 4;
      const error = data[offset] + data[offset + 1] + data[offset + 2];
      comparedPixels++;
      if (error) differentPixels++;
      channelError += error;
    }
  }
  return {
    excluded: comparedPixels === 0,
    comparedPixels,
    differentPixels,
    differentPercent: comparedPixels ? Number((100 * differentPixels / comparedPixels).toFixed(4)) : 0,
    meanChannelError: comparedPixels ? Number((channelError / (3 * comparedPixels)).toFixed(4)) : 0,
  };
}

function compare(actualPath: string, outputDirectory: string, approvedChanges: string[]) {
  const references = join(import.meta.dir, "../references");
  const baseline = JSON.parse(readFileSync(join(references, "canvas-baseline.json"), "utf8")) as Baseline;
  const referencePath = join(references, baseline.reference);
  const referenceBytes = readFileSync(referencePath);
  if (createHash("sha256").update(referenceBytes).digest("hex") !== baseline.sha256) {
    throw new Error("The reference image changed. Restore the supplied baseline.");
  }

  const reference = PNG.sync.read(referenceBytes);
  const actual = PNG.sync.read(readFileSync(actualPath));
  const { width, height } = reference;
  if (actual.width !== width || actual.height !== height) {
    throw new Error("Expected " + width + "×" + height + " pixels, got " + actual.width + "×" + actual.height + ". Do not resize the baseline.");
  }

  const mask = new Uint8Array(width * height).fill(1);
  for (const { left, top, right, bottom } of baseline.pageInteriors) {
    exclude(mask, reference, [left, top, right, bottom]);
  }
  const changes = approvedChanges.map(id => {
    if (!Object.hasOwn(baseline.approvedChanges ?? {}, id)) throw new Error("Unknown approved change: " + id);
    const change = baseline.approvedChanges[id];
    for (const bounds of change.regions) exclude(mask, reference, bounds);
    return { id, ...change };
  });

  const { difference, overlay } = comparePixels(reference, actual, mask);
  const overall = measure(difference, mask);
  const pixelExact = overall.differentPixels === 0;
  const report = {
    reference: referencePath,
    actual: realpathSync(actualPath),
    baselineSha256: baseline.sha256,
    size: [width, height],
    excluded: baseline.pageInteriors,
    approvedChanges: changes,
    overall,
    regions: Object.fromEntries(Object.entries(baseline.regions).map(([name, bounds]) => [
      name, measure(difference, mask, bounds),
    ])),
    pixelExact,
  };

  mkdirSync(outputDirectory, { recursive: true });
  const reportPath = join(outputDirectory, "comparison.json");
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  writeFileSync(join(outputDirectory, "difference.png"), PNG.sync.write(difference, { colorType: 2 }));
  writeFileSync(join(outputDirectory, "changed-pixels.png"), PNG.sync.write(overlay, { colorType: 2 }));
  console.log(JSON.stringify({ pixelExact, ...overall, report: resolve(reportPath) }, null, 2));
  return pixelExact;
}

function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: "string" },
      "approved-change": { type: "string", multiple: true, default: [] },
      help: { type: "boolean", short: "h" },
    },
  });
  const usage = "Usage: bun compare_canvas.ts <actual.png> --output <dir> [--approved-change <name>]";
  if (values.help) {
    console.log(usage);
    return;
  }
  if (positionals.length !== 1 || !values.output) throw new Error(usage);
  process.exitCode = compare(positionals[0], values.output, values["approved-change"]) ? 0 : 1;
}

if (import.meta.main) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
