/**
 * One-off backfill of the first-frame cover (docs/operations/VIDEO-PIPELINE.md §11) for own-HLS versions encoded
 * before the encoder wrote first-frame.jpg. Run INSIDE the encoder container (it has ffmpeg, R2 credentials and
 * DATABASE_URL):
 *
 *   docker compose exec encoder npx tsx scripts/ops/backfill-first-frame.ts                  (dry run: lists what it would do)
 *   docker compose exec encoder npx tsx scripts/ops/backfill-first-frame.ts --preview /work/ff (writes the JPEGs locally only)
 *   docker compose exec encoder npx tsx scripts/ops/backfill-first-frame.ts --apply          (uploads + sets VideoAsset.firstFrameFile)
 *   ... --video <videoId>   only that video;   ... --all-versions   also READY versions that are not the active one
 *
 * For each READY SELF_HLS asset without a cover (by default only the one an ACTIVE playback route points at): reads
 * master.m3u8 from the private HLS bucket, picks the top rendition, joins its init segment and first segment, decodes
 * the first frame with ffmpeg (scripts/hls/first-frame.mjs), uploads it as <objectKey>/first-frame.jpg (same prefix
 * as the stream, so the delivery Worker serves it only with the stream's token) and only THEN records the file name on
 * the asset (conditional on firstFrameFile still being null). Idempotent: a second run skips what is done. Deletes
 * nothing; a failed video is reported and the run continues. Never touches assets with a pending cleanup.
 */
import { mkdtemp, mkdir, rm, writeFile, copyFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { GetObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { prisma } from "@/lib/prisma";
import { FIRST_FRAME_FILE, hlsContentType } from "@/lib/modules/video-pipeline/domain/keys";
import { HlsWriter, hlsBucketName, makeR2Client, readR2Credentials } from "@/lib/modules/video-pipeline/infrastructure/r2-storage";
import { extractFirstFrame, firstFrameSources } from "@/scripts/hls/first-frame.mjs";

type Options = { apply: boolean; preview: string | null; videoId: string | null; allVersions: boolean };

export function parseBackfillArgs(argv: string[]): Options {
  const valueOf = (flag: string) => {
    const i = argv.indexOf(flag);
    if (i < 0) return null;
    const v = argv[i + 1];
    if (!v || v.startsWith("--")) throw new Error(`${flag} needs a value`);
    return v;
  };
  const known = new Set(["--apply", "--preview", "--video", "--all-versions"]);
  for (const a of argv) if (a.startsWith("--") && !known.has(a)) throw new Error(`unknown option ${a}`);
  const opts = { apply: argv.includes("--apply"), preview: valueOf("--preview"), videoId: valueOf("--video"), allVersions: argv.includes("--all-versions") };
  if (opts.apply && opts.preview) throw new Error("--apply and --preview exclude each other");
  return opts;
}

async function readObject(client: S3Client, bucket: string, key: string): Promise<Buffer> {
  const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!res.Body) throw new Error(`empty object ${key}`);
  return Buffer.from(await res.Body.transformToByteArray());
}

async function main() {
  const opts = parseBackfillArgs(process.argv.slice(2));
  const credentials = readR2Credentials();
  if (!credentials) throw new Error("R2 credentials are missing (CLOUDFLARE_R2_ACCOUNT_ID / _ACCESS_KEY_ID / _SECRET_ACCESS_KEY).");
  const client = makeR2Client(credentials);
  const bucket = hlsBucketName();
  const writer = new HlsWriter(client, bucket);

  const assets = await prisma.videoAsset.findMany({
    where: {
      provider: "SELF_HLS",
      processingState: "READY",
      firstFrameFile: null,
      cleanupPendingAt: null,
      ...(opts.videoId ? { videoId: opts.videoId } : {}),
      ...(opts.allVersions ? {} : { playbackRoutes: { some: { status: "ACTIVE" } } }),
    },
    select: { id: true, videoId: true, objectKey: true, bucket: true, video: { select: { slug: true } } },
    orderBy: { createdAt: "asc" },
  });
  const mode = opts.apply ? "APPLY" : opts.preview ? `PREVIEW -> ${opts.preview}` : "DRY RUN (add --apply)";
  console.log(`${mode}: ${assets.length} version(s) without a first-frame cover in bucket ${bucket}`);
  if (opts.preview) await mkdir(opts.preview, { recursive: true });

  let done = 0;
  let failed = 0;
  for (const asset of assets) {
    const label = `${asset.video?.slug ?? asset.videoId} ${asset.objectKey}`;
    if (asset.bucket && asset.bucket !== bucket) {
      console.log(`skip ${label}: asset bucket ${asset.bucket} is not ${bucket}`);
      continue;
    }
    if (!opts.apply && !opts.preview) {
      console.log(`would add ${asset.objectKey}/${FIRST_FRAME_FILE} (${label})`);
      continue;
    }
    const work = await mkdtemp(path.join(os.tmpdir(), "first-frame-"));
    try {
      const key = (rel: string) => `${asset.objectKey}/${rel}`;
      const master = (await readObject(client, bucket, key("master.m3u8"))).toString("utf8");
      const src = await firstFrameSources(master, async (rel: string) => (await readObject(client, bucket, key(rel))).toString("utf8"));
      const joined = path.join(work, "start.mp4");
      await writeFile(joined, Buffer.concat([await readObject(client, bucket, key(src.init)), await readObject(client, bucket, key(src.segment))]));
      const out = path.join(work, FIRST_FRAME_FILE);
      await extractFirstFrame({ input: joined, outFile: out });
      if (opts.preview) {
        const target = path.join(opts.preview, `${asset.videoId}-${asset.id}.jpg`);
        await copyFile(out, target);
        console.log(`preview ${label}: ${src.variant} -> ${target}`);
      } else {
        await writer.putFile(key(FIRST_FRAME_FILE), out, hlsContentType(FIRST_FRAME_FILE));
        if (!(await writer.exists(key(FIRST_FRAME_FILE)))) throw new Error("uploaded cover is not visible in R2");
        const updated = await prisma.videoAsset.updateMany({ where: { id: asset.id, firstFrameFile: null }, data: { firstFrameFile: FIRST_FRAME_FILE } });
        console.log(`added ${label}: ${src.variant} -> ${FIRST_FRAME_FILE}${updated.count === 0 ? " (asset already had a cover)" : ""}`);
      }
      done += 1;
    } catch (error) {
      failed += 1;
      console.error(`FAILED ${label}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      await rm(work, { recursive: true, force: true }).catch(() => undefined);
    }
  }
  console.log(JSON.stringify({ mode: opts.apply ? "apply" : opts.preview ? "preview" : "dry-run", candidates: assets.length, done, failed }));
  if (failed > 0) process.exitCode = 1;
}

if (process.argv[1] && /backfill-first-frame\.ts$/.test(process.argv[1])) {
  main()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
