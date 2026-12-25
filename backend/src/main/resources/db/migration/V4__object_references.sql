-- Keep every existing key, including legacy uploads with identical content.
CREATE TABLE stored_objects (
 object_key varchar(120) PRIMARY KEY, owner_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 bytes bigint NOT NULL CHECK(bytes>=0), sha256 varchar(64),
 refs integer NOT NULL DEFAULT 0 CHECK(refs>=0),
 UNIQUE(owner_id,object_key,bytes)
);
INSERT INTO stored_objects(object_key,owner_id,bytes,refs)
 SELECT object_key,owner_id,bytes,1 FROM items WHERE NOT folder;
CREATE INDEX owner_digest ON stored_objects(owner_id,bytes,sha256);
ALTER TABLE items DROP CONSTRAINT items_object_key_key;
ALTER TABLE items ADD CONSTRAINT object_owner FOREIGN KEY(owner_id,object_key,bytes)
 REFERENCES stored_objects(owner_id,object_key,bytes) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX object_refs ON items(object_key) WHERE object_key IS NOT NULL;

CREATE FUNCTION track_references() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE left_over integer;
BEGIN
 IF TG_OP='INSERT' AND NOT NEW.folder THEN
   UPDATE stored_objects SET refs=refs+1 WHERE object_key=NEW.object_key AND owner_id=NEW.owner_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Unknown storage record'; END IF;
 ELSIF TG_OP='DELETE' AND NOT OLD.folder THEN
   UPDATE stored_objects SET refs=refs-1 WHERE object_key=OLD.object_key RETURNING refs INTO left_over;
   IF left_over=0 THEN
     INSERT INTO pending_deletes(object_key,bytes) VALUES(OLD.object_key,OLD.bytes);
     DELETE FROM stored_objects WHERE object_key=OLD.object_key;
   END IF;
 ELSIF TG_OP='UPDATE' AND (OLD.object_key IS DISTINCT FROM NEW.object_key OR OLD.owner_id<>NEW.owner_id OR OLD.bytes<>NEW.bytes) THEN
   RAISE EXCEPTION 'Object references are immutable';
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER item_refs AFTER INSERT OR UPDATE OR DELETE ON items
 FOR EACH ROW EXECUTE FUNCTION track_references();
