-- Where a server sits in its owner's list; people drag to reorder. Existing
-- servers keep the order they were created in.
ALTER TABLE instances ADD COLUMN position INTEGER;
UPDATE instances SET position = (
    SELECT COUNT(*) FROM instances AS earlier
    WHERE earlier.created_at < instances.created_at
       OR (earlier.created_at = instances.created_at AND earlier.id < instances.id)
);
