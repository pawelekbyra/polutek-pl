// Seed of the LOCAL test environment (docs/operations/DEVICE-TESTING.md). Never run it against a real database: it refuses
// anything but a loopback DATABASE_URL. Idempotent (upserts), so `npm run dev:local-premium` can run it on every start.
//
// Accounts (password: LOCAL_TEST_PASSWORD from .env.local, hashed with Better Auth's own scrypt, e-mail already verified):
//   LOCAL_ADMIN_EMAIL    ADMIN, owner of the main channel (the "creator")
//   LOCAL_USER_EMAIL     ordinary signed-in account, no Premium
//   LOCAL_PREMIUM_EMAIL  ordinary account with an ACTIVE Premium pass (tip gate card, Premium videos)
import { AccessTier, PrismaClient, SystemRole, VideoStatus } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";

const url = process.env.DATABASE_URL ?? "";
let host = "";
try {
  host = new URL(url).hostname;
} catch {
  /* handled below */
}
if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
  console.error("seed-local-premium: DATABASE_URL must point at a loopback host (localhost/127.0.0.1). Refusing to seed.");
  process.exit(1);
}

const password = process.env.LOCAL_TEST_PASSWORD ?? "";
if (password.length < 10) {
  console.error("seed-local-premium: LOCAL_TEST_PASSWORD (>= 10 characters) is missing; copy .env.local.example to .env.local.");
  process.exit(1);
}

const prisma = new PrismaClient();
const DAY = 86_400_000;

const accounts = [
  { id: "local_admin", email: process.env.LOCAL_ADMIN_EMAIL ?? "admin@local.test", name: "Local Creator", role: SystemRole.ADMIN },
  { id: "local_user", email: process.env.LOCAL_USER_EMAIL ?? "user@local.test", name: "Local Viewer", role: SystemRole.USER },
  { id: "local_premium", email: process.env.LOCAL_PREMIUM_EMAIL ?? "premium@local.test", name: "Local Premium", role: SystemRole.USER },
] as const;

// Premium videos are the slugs in DEFAULT_PREMIUM_SLUGS (lib/modules/patron-zone/domain/config.ts).
const videos = [
  { slug: "local-hero", title: "Local hero video (free)", tier: AccessTier.PUBLIC, hero: true, views: 125_400 },
  { slug: "local-public-1", title: "Public video one", tier: AccessTier.PUBLIC, hero: false, views: 8_200 },
  { slug: "local-public-2", title: "Public video two", tier: AccessTier.PUBLIC, hero: false, views: 3_100 },
  { slug: "local-members", title: "Material for signed-in viewers", tier: AccessTier.LOGGED_IN, hero: false, views: 5_000 },
  { slug: "jj", title: "Premium video (JJ)", tier: AccessTier.PUBLIC, hero: false, views: 900 },
  { slug: "test-transkodowania", title: "Premium video (transcoding test)", tier: AccessTier.PUBLIC, hero: false, views: 450 },
];

async function main() {
  const passwordHash = await hashPassword(password);

  for (const a of accounts) {
    await prisma.user.upsert({
      where: { email: a.email },
      update: { role: a.role, name: a.name, emailVerified: true, onboardingPending: false },
      create: { id: a.id, email: a.email, name: a.name, role: a.role, emailVerified: true, onboardingPending: false, language: "pl" },
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { email: a.email } });
    const credential = await prisma.account.findFirst({ where: { userId: user.id, providerId: "credential" } });
    if (credential) {
      await prisma.account.update({ where: { id: credential.id }, data: { password: passwordHash } });
    } else {
      await prisma.account.create({ data: { id: `cred_${user.id}`, accountId: user.id, providerId: "credential", userId: user.id, password: passwordHash } });
    }
  }

  const admin = await prisma.user.findUniqueOrThrow({ where: { email: accounts[0].email } });
  const creator = await prisma.creator.upsert({
    where: { slug: "polutek" },
    update: { name: "Local Creator", status: "ACTIVE" },
    create: { userId: admin.id, slug: "polutek", name: "Local Creator", bio: "Local test channel (seeded).", subscribersCount: 12_500, status: "ACTIVE" },
  });
  await prisma.appSetting.upsert({
    where: { key: "main_channel_id" },
    update: { value: creator.id },
    create: { key: "main_channel_id", value: creator.id },
  });

  let order = 0;
  for (const v of videos) {
    const data = {
      title: v.title,
      description: `Seeded test video "${v.title}". No real media: the page layout is what is being tested.`,
      thumbnailUrl: "/wuthering.jpg",
      duration: "04:12",
      tier: v.tier,
      isMainFeatured: v.hero,
      showInSidebar: true,
      sidebarOrder: order++,
      views: v.views,
      likesCount: 120,
      status: VideoStatus.PUBLISHED,
      publishedAt: new Date(Date.now() - order * DAY),
    };
    await prisma.video.upsert({ where: { slug: v.slug }, update: data, create: { ...data, slug: v.slug, creatorId: creator.id } });
  }

  // A creator comment and a viewer comment on the hero video (avatar ring, comment layout).
  const hero = await prisma.video.findUniqueOrThrow({ where: { slug: "local-hero" } });
  const premiumUser = await prisma.user.findUniqueOrThrow({ where: { email: accounts[2].email } });
  if ((await prisma.comment.count({ where: { videoId: hero.id } })) === 0) {
    const top = await prisma.comment.create({ data: { text: "First comment from a Premium viewer.", authorId: premiumUser.id, videoId: hero.id, creatorId: creator.id } });
    await prisma.comment.create({ data: { text: "Reply from the channel owner.", authorId: admin.id, videoId: hero.id, creatorId: creator.id, parentId: top.id } });
  }

  // The Premium pass: one AppSetting row per account (lib/modules/patron-zone/infrastructure/pass-store.ts), a DEMO grant,
  // ACTIVE for 30 days from now. Same shape as passRecordSchema (v3); no Payment row, no money.
  const now = new Date();
  const pass = {
    v: 3,
    provider: "DEMO",
    ref: "local-seed",
    productId: "ACCESS_30D",
    priceMinor: 1499,
    totalMinor: 1499,
    currency: "PLN",
    method: "card",
    paymentIds: [],
    lifetime: false,
    lifetimePaymentId: null,
    grantedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 30 * DAY).toISOString(),
    consents: { termsVersion: "patron-2026-12-09", waiverAt: now.toISOString() },
  };
  const key = `xp.premium_pass:${premiumUser.id}`;
  const value = JSON.stringify(pass);
  await prisma.appSetting.upsert({ where: { key }, update: { value }, create: { key, value, updatedBy: "local-seed" } });

  console.log(`seed-local-premium: ${accounts.length} accounts, ${videos.length} videos, Premium pass active until ${pass.expiresAt.slice(0, 10)}.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
