import { createReadStream, createWriteStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { DEFAULT_HLS_BUCKET } from "../domain/keys";
import { verifyHlsOutput, type HlsOutputVerification } from "../domain/verify-hls-output";

export interface R2Credentials {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Reads the shared R2 credentials (same variables as the originals/thumbnail clients). */
export function readR2Credentials(env: NodeJS.ProcessEnv = process.env): R2Credentials | null {
  const accountId = env.CLOUDFLARE_R2_ACCOUNT_ID;
  const accessKeyId = env.CLOUDFLARE_R2_ACCESS_KEY_ID;
  const secretAccessKey = env.CLOUDFLARE_R2_SECRET_ACCESS_KEY;
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  return { accountId, accessKeyId, secretAccessKey };
}

export function makeR2Client(credentials: R2Credentials, options: { testEndpoint?: string } = {}): S3Client {
  let endpoint = `https://${credentials.accountId}.r2.cloudflarestorage.com`;
  let forcePathStyle = false;
  let maxAttempts = 5;
  // An EMPTY value means "not set" (e.g. `VIDEO_WORKER_TEST_S3_ENDPOINT=` in an env file): it must not
  // block every production R2 client (audit U6).
  const testEndpoint = options.testEndpoint?.trim();
  if (testEndpoint) {
    let parsed: URL;
    try {
      parsed = new URL(testEndpoint);
    } catch {
      throw new Error("The video worker test endpoint must be a loopback HTTP URL");
    }
    const testRuntime = process.env.NODE_ENV === "test"
      || (process.env.NODE_ENV === "development" && process.env.VIDEO_WORKER_TEST_RUNTIME === "true");
    if (!testRuntime
      || parsed.protocol !== "http:"
      || !["127.0.0.1", "[::1]", "localhost"].includes(parsed.hostname)
      || parsed.username !== ""
      || parsed.password !== ""
      || parsed.pathname !== "/"
      || parsed.search !== ""
      || parsed.hash !== "") {
      throw new Error("The video worker test endpoint must be a loopback HTTP URL in a test runtime");
    }
    endpoint = parsed.origin;
    forcePathStyle = true;
    maxAttempts = 1;
  }
  return new S3Client({
    region: "auto",
    endpoint,
    forcePathStyle,
    credentials: { accessKeyId: credentials.accessKeyId, secretAccessKey: credentials.secretAccessKey },
    maxAttempts,
  });
}

export function hlsBucketName(env: NodeJS.ProcessEnv = process.env): string {
  return env.CLOUDFLARE_R2_BUCKET_HLS || DEFAULT_HLS_BUCKET;
}

function isNotFound(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === "NoSuchKey" || e?.name === "NotFound" || e?.$metadata?.httpStatusCode === 404;
}

function nextPageToken(isTruncated: boolean | undefined, nextToken: string | undefined, currentToken: string | undefined): string | undefined {
  if (!isTruncated) return undefined;
  if (!nextToken || nextToken === currentToken) {
    throw new Error("R2 returned a truncated object list without a new continuation token");
  }
  return nextToken;
}

const DELETE_OBJECT_MAX_ATTEMPTS = 3;
const TRANSIENT_DELETE_CODES = new Set([
  "InternalError",
  "OperationAborted",
  "RequestTimeout",
  "ServiceUnavailable",
  "SlowDown",
  "Throttling",
  "ThrottlingException",
]);

export class R2DeleteObjectsError extends Error {
  constructor(readonly failedCount: number, readonly errorCodes: string[], readonly removedCount: number) {
    super(`R2 DeleteObjects failed for ${failedCount} object(s) after confirming ${removedCount} removal(s): ${errorCodes.join(", ") || "unknown error"}`);
    this.name = "R2DeleteObjectsError";
  }
}

async function deleteKeysWithRetry(client: S3Client, bucket: string, keys: string[]) {
  let pending = keys;
  let removed = 0;
  const failures: string[] = [];

  for (let attempt = 1; pending.length > 0 && attempt <= DELETE_OBJECT_MAX_ATTEMPTS; attempt += 1) {
    const requested = new Set(pending);
    const result = await client.send(new DeleteObjectsCommand({
      Bucket: bucket,
      Delete: { Objects: pending.map((Key) => ({ Key })), Quiet: false },
    }));
    const deleted = new Set<string>();
    for (const item of result.Deleted ?? []) {
      if (!item.Key || !requested.has(item.Key) || deleted.has(item.Key)) {
        throw new Error("R2 DeleteObjects returned an invalid Deleted entry");
      }
      deleted.add(item.Key);
    }

    const errors = new Map<string, string>();
    for (const item of result.Errors ?? []) {
      const code = item.Code || "Unknown";
      if (!item.Key || !requested.has(item.Key) || errors.has(item.Key) || deleted.has(item.Key)) {
        throw new Error("R2 DeleteObjects returned an invalid Errors entry");
      }
      errors.set(item.Key, code);
    }

    const retry: string[] = [];
    for (const key of pending) {
      if (deleted.has(key)) {
        removed += 1;
        continue;
      }
      const code = errors.get(key);
      if (!code) throw new Error("R2 DeleteObjects returned no result for a requested object");
      if (code === "NoSuchKey" || code === "NotFound") continue; // already absent is idempotent, but not counted as removed
      if (TRANSIENT_DELETE_CODES.has(code) && attempt < DELETE_OBJECT_MAX_ATTEMPTS) retry.push(key);
      else failures.push(code);
    }

    pending = retry;
    if (pending.length > 0) await new Promise((resolve) => setTimeout(resolve, 25 * 2 ** (attempt - 1)));
  }

  return { removed, failures };
}

/** Streams objects of the PRIVATE originals bucket to local disk. */
export class OriginalsReader {
  constructor(private readonly client: S3Client) {}

  async head(bucket: string, key: string): Promise<{ exists: boolean; sizeBytes: number | null }> {
    try {
      const r = await this.client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      return { exists: true, sizeBytes: r.ContentLength ?? null };
    } catch (err) {
      if (isNotFound(err)) return { exists: false, sizeBytes: null };
      throw err;
    }
  }

  /** Downloads to `destPath`; `onBytes(done, total)` is throttled by the caller. */
  async download(
    bucket: string,
    key: string,
    destPath: string,
    opts: { signal?: AbortSignal; onBytes?: (done: number, total: number) => void } = {},
  ): Promise<number> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: key }), { abortSignal: opts.signal });
    if (!res.Body) throw new Error("R2 returned an empty body");
    const total = res.ContentLength ?? 0;
    let done = 0;
    const body = res.Body as Readable;
    body.on("data", (chunk: Buffer) => {
      done += chunk.length;
      opts.onBytes?.(done, total);
    });
    await pipeline(body, createWriteStream(destPath), opts.signal ? { signal: opts.signal } : undefined);
    return done;
  }
}

const PUT_FILE_MAX_ATTEMPTS = 4;
const PUT_FILE_RETRY_MS = 1000;

/** Writes/deletes objects of the private HLS bucket `polutek-hls`. */
export class HlsWriter {
  constructor(
    private readonly client: S3Client,
    readonly bucket: string,
  ) {}

  async putFile(key: string, filePath: string, contentType: string, signal?: AbortSignal, cacheControl?: string): Promise<number> {
    const { size } = await stat(filePath);
    // The SDK cannot repeat a request whose body is a stream, so one passing R2 error would restart a long encode
    // from zero: every attempt opens the file again.
    for (let attempt = 1; ; attempt += 1) {
      const body = createReadStream(filePath);
      try {
        await this.client.send(
          new PutObjectCommand({
            Bucket: this.bucket,
            Key: key,
            Body: body,
            ContentLength: size,
            ContentType: contentType,
            ...(cacheControl ? { CacheControl: cacheControl } : {}),
          }),
          signal ? { abortSignal: signal } : undefined,
        );
        return size;
      } catch (error) {
        if (attempt >= PUT_FILE_MAX_ATTEMPTS || signal?.aborted) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * PUT_FILE_RETRY_MS));
      } finally {
        body.destroy();
      }
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return true;
    } catch (err) {
      if (isNotFound(err)) return false;
      throw err;
    }
  }

  async countPrefix(prefix: string): Promise<number> {
    let count = 0;
    let token: string | undefined;
    do {
      const r = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
      count += r.KeyCount ?? 0;
      token = nextPageToken(r.IsTruncated, r.NextContinuationToken, token);
    } while (token);
    return count;
  }

  async verifyOutput(assetKey: string): Promise<HlsOutputVerification> {
    const prefix = `${assetKey}/`;
    const objectKeys: string[] = [];
    let token: string | undefined;
    do {
      const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
      for (const object of page.Contents ?? []) if (object.Key) objectKeys.push(object.Key);
      token = nextPageToken(page.IsTruncated, page.NextContinuationToken, token);
    } while (token);

    return verifyHlsOutput(prefix, objectKeys, async (key) => {
      try {
        const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
        if (!result.Body) return null;
        return result.Body.transformToString();
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    });
  }

  /**
   * Deletes every object under `prefix` (must end with "/"). Returns how many were removed.
   * `keepPrefixes` (each inside `prefix`) are skipped: nested outputs of other assets stay intact.
   */
  async deletePrefix(prefix: string, options: { keepPrefixes?: string[] } = {}): Promise<number> {
    if (!prefix.endsWith("/") || prefix.split("/").filter(Boolean).length < 4) {
      throw new Error(`Refusing to delete a too-broad prefix: ${prefix}`);
    }
    const keepPrefixes = options.keepPrefixes ?? [];
    for (const keep of keepPrefixes) {
      if (!keep.startsWith(prefix) || !keep.endsWith("/") || keep === prefix) {
        throw new Error(`Invalid keep prefix ${keep} for ${prefix}`);
      }
    }
    let removed = 0;
    const failures: string[] = [];
    let token: string | undefined;
    do {
      const list = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
      const nextToken = nextPageToken(list.IsTruncated, list.NextContinuationToken, token);
      const keys = (list.Contents ?? [])
        .map((o) => o.Key)
        .filter((k): k is string => Boolean(k))
        .filter((k) => !keepPrefixes.some((keep) => k.startsWith(keep)));
      if (keys.length > 0) {
        const result = await deleteKeysWithRetry(this.client, this.bucket, keys);
        removed += result.removed;
        failures.push(...result.failures);
      }
      token = nextToken;
    } while (token);
    if (failures.length > 0) throw new R2DeleteObjectsError(failures.length, [...new Set(failures)], removed);
    return removed;
  }
}
