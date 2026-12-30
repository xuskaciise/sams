/* eslint-disable */
// Admin access recovery, run by the deploy (.github/workflows/deploy.yml)
// ONLY when the GitHub secret ADMIN_RESET_PASSWORD is set. Creates — or
// unlocks and resets — the admin account `admin@sams.local` with that
// password and forces a password change at the first login.
//
// The password never lives in this (public) repository. Each secret value is
// applied ONCE: a sha256 fingerprint is kept in the audit log, so later
// deploys don't overwrite the new password the admin chose. Set a new secret
// value to reset again; delete the secret when it is no longer needed.
const crypto = require("crypto");
const { PrismaClient } = require("@prisma/client");
const argon2 = require("argon2");

const USERNAME = process.env.ADMIN_RESET_USERNAME || "admin@sams.local";
const password = process.env.ADMIN_RESET_PASSWORD || "";

async function main() {
  if (!password) {
    console.log("admin-access: no ADMIN_RESET_PASSWORD — nothing to do.");
    return;
  }
  if (password.length < 8) {
    console.log("admin-access: ADMIN_RESET_PASSWORD must be at least 8 characters — skipped.");
    return;
  }
  const prisma = new PrismaClient();
  try {
    const fingerprint = crypto.createHash("sha256").update(`${USERNAME}\n${password}`).digest("hex");
    const done = await prisma.auditLog.findFirst({
      where: { action: "ADMIN_ACCESS_RESET", newValue: { path: ["fingerprint"], equals: fingerprint } },
      select: { id: true },
    });
    if (done) {
      console.log("admin-access: this secret was already applied — skipped (set a new value to reset again).");
      return;
    }

    const role = await prisma.role.findUnique({ where: { name: "ADMIN" } });
    if (!role) throw new Error("ADMIN role is missing — run the seed first.");
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const existing = await prisma.user.findUnique({ where: { username: USERNAME } });
    const data = {
      passwordHash,
      mustChangePw: true,
      isActive: true,
      deletedAt: null,
      failedLogins: 0,
      lockedUntil: null,
      pendingCredential: null,
    };
    const user = existing
      ? await prisma.user.update({ where: { id: existing.id }, data })
      : await prisma.user.create({
          data: { ...data, username: USERNAME, email: USERNAME.includes("@") ? USERNAME : null, fullName: "System Administrator" },
        });
    await prisma.userRole.upsert({
      where: { userId_roleId: { userId: user.id, roleId: role.id } },
      update: {},
      create: { userId: user.id, roleId: role.id },
    });
    // Logged-in sessions of this account end (the password changed).
    await prisma.session.deleteMany({ where: { userId: user.id } });
    await prisma.auditLog.create({
      data: {
        action: "ADMIN_ACCESS_RESET",
        entity: "User",
        entityId: user.id,
        newValue: { username: USERNAME, created: !existing, via: "deploy", fingerprint },
      },
    });
    console.log(`admin-access: ${existing ? "reset" : "created"} ${USERNAME} — log in and choose a new password.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  // Never fail the deploy over this.
  console.log(`admin-access warning: ${e && e.message ? e.message : e}`);
});
