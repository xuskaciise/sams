-- Coding challenges: count of blocked pastes per team (shown on the live screen).
ALTER TABLE "coding_challenge_contestants" ADD COLUMN "paste_attempts" INTEGER NOT NULL DEFAULT 0;
