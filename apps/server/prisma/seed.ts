import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient, PlayerRole, MatchStatus, UserRole } from "@prisma/client";

const prisma = new PrismaClient();

const BCRYPT_ROUNDS = 12;

async function seedAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  const displayName =
    process.env.SEED_ADMIN_DISPLAY_NAME?.trim() || "Match Administrator";

  if (!email || !password) {
    console.warn(
      "[seed] Skipping admin creation: SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must both be set."
    );
    return;
  }

  if (password.length < 12) {
    throw new Error(
      "SEED_ADMIN_PASSWORD must be at least 12 characters long."
    );
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const admin = await prisma.user.upsert({
    where: { email },
    update: {
      displayName,
      role: UserRole.ADMIN,
    },
    create: {
      email,
      passwordHash,
      displayName,
      role: UserRole.ADMIN,
    },
    select: {
      id: true,
      email: true,
      displayName: true,
      role: true,
    },
  });

  console.log(`[seed] Admin account ensured: ${admin.email} (${admin.role})`);
}

async function seedDemoMatch() {
  const matchId = "match-ind-aus-t20-demo";

  const match = await prisma.match.upsert({
    where: { id: matchId },
    update: {},
    create: {
      id: matchId,
      title: "India vs Australia — 1st T20I",
      teamA: "India",
      teamB: "Australia",
      venue: "Wankhede Stadium, Mumbai",
      oversLimit: 20,
      status: MatchStatus.SCHEDULED,
      currentInnings: 1,
      battingTeam: "India",
      bowlingTeam: "Australia",
      runs: 0,
      wickets: 0,
      ballsBowled: 0,
      lastSeq: 0,
    },
  });

  const players: Array<{
    name: string;
    team: string;
    role: PlayerRole;
    battingOrder: number;
  }> = [
    { name: "Yashasvi Jaiswal", team: "India", role: PlayerRole.BATTER, battingOrder: 1 },
    { name: "Rohit Sharma", team: "India", role: PlayerRole.BATTER, battingOrder: 2 },
    { name: "Virat Kohli", team: "India", role: PlayerRole.BATTER, battingOrder: 3 },
    { name: "Suryakumar Yadav", team: "India", role: PlayerRole.BATTER, battingOrder: 4 },
    { name: "Rishabh Pant", team: "India", role: PlayerRole.WICKET_KEEPER, battingOrder: 5 },
    { name: "Hardik Pandya", team: "India", role: PlayerRole.ALL_ROUNDER, battingOrder: 6 },
    { name: "Jasprit Bumrah", team: "India", role: PlayerRole.BOWLER, battingOrder: 7 },
    { name: "Travis Head", team: "Australia", role: PlayerRole.BATTER, battingOrder: 1 },
    { name: "Mitchell Marsh", team: "Australia", role: PlayerRole.ALL_ROUNDER, battingOrder: 2 },
    { name: "Glenn Maxwell", team: "Australia", role: PlayerRole.ALL_ROUNDER, battingOrder: 3 },
    { name: "Josh Inglis", team: "Australia", role: PlayerRole.WICKET_KEEPER, battingOrder: 4 },
    { name: "Pat Cummins", team: "Australia", role: PlayerRole.BOWLER, battingOrder: 5 },
    { name: "Mitchell Starc", team: "Australia", role: PlayerRole.BOWLER, battingOrder: 6 },
    { name: "Adam Zampa", team: "Australia", role: PlayerRole.BOWLER, battingOrder: 7 },
  ];

  for (const player of players) {
    await prisma.player.upsert({
      where: {
        matchId_team_name: {
          matchId: match.id,
          team: player.team,
          name: player.name,
        },
      },
      update: {
        role: player.role,
        battingOrder: player.battingOrder,
      },
      create: {
        matchId: match.id,
        ...player,
      },
    });
  }

  console.log(
    `[seed] Demo match ensured: ${match.title} with ${players.length} players`
  );
}

async function main() {
  await seedAdmin();
  await seedDemoMatch();
}

main()
  .catch((error) => {
    console.error("[seed] Failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
