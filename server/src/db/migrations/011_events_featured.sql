-- Featured events flag controlled by Admin for "Coming to PEARL 2027" attractions on the opening page
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE events
SET is_featured = TRUE
WHERE slug IN (
  'punchline-fever',
  'neon-party',
  'odyssey',
  'basement-rave',
  'floor-is-lava-cypher',
  'mirrorball-mindgames',
  'casino-rooms',
  'escape-room'
);
