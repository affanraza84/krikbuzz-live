-- Add BYE and LEG_BYE legal extra delivery types
ALTER TYPE "BallEventType" ADD VALUE IF NOT EXISTS 'BYE';
ALTER TYPE "BallEventType" ADD VALUE IF NOT EXISTS 'LEG_BYE';
