-- A photograph on the student record.
--
-- The handoff puts a face on the card view and on the profile, and a class
-- teacher checking who is in 6-B is doing recognition rather than lookup - the
-- reason the grid exists at all (S1-WEB-21). Until now there was nowhere to put
-- one.
--
-- What is stored here is a KEY, not an image. Bytes in Postgres survive exactly
-- as long as they are small and few, and a school with nineteen hundred
-- students has nineteen hundred photographs: the table doubles the size of the
-- backup, every SELECT that forgets to exclude the column drags them across the
-- wire, and the one thing a database is good at - querying - is not something
-- anybody wants to do to a JPEG. The object lives in the store that S1-INF-03
-- provisions; this column says which object.

ALTER TABLE student
  -- Opaque to the database. The storage layer owns its shape, and it always
  -- begins with the tenant so that a key leaked into a log or a URL cannot be
  -- read as another school's object by changing the last path segment.
  ADD COLUMN photo_key text,

  -- Kept beside the key rather than sniffed on the way out. The store returns
  -- bytes; deciding they are a JPEG by looking at them is how a file somebody
  -- renamed becomes a content type the browser is willing to execute.
  ADD COLUMN photo_content_type text,

  -- When it was taken down or replaced, for the same reason every other table
  -- carries one: "there is no photo" and "the photo was removed on Tuesday"
  -- are different answers and only one of them is auditable.
  ADD COLUMN photo_updated_at timestamptz;

ALTER TABLE student
  ADD CONSTRAINT student_photo_type_known
    -- The three a browser renders everywhere and none of the ones it does not.
    -- SVG is deliberately absent: it is a document that can carry script, and
    -- a school photograph that can run JavaScript is a stored XSS with a face
    -- on it.
    CHECK (photo_content_type IS NULL
           OR photo_content_type IN ('image/jpeg', 'image/png', 'image/webp')),

  -- Both or neither. A key with no type cannot be served, and a type with no
  -- key describes nothing.
  ADD CONSTRAINT student_photo_complete
    CHECK ((photo_key IS NULL) = (photo_content_type IS NULL));

COMMENT ON COLUMN student.photo_key IS
  'Object key in the file store, tenant-prefixed. Never the image itself.';
