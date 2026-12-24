-- Tells the live editing server, through NOTIFY, about changes that matter to people
-- who have a demo open. Triggers, so no place that writes can forget it.

CREATE FUNCTION "notify_live"(message jsonb) RETURNS void AS $$
  SELECT pg_notify('live_editing', message::text);
$$ LANGUAGE sql;

CREATE FUNCTION "live_session_ended"() RETURNS trigger AS $$
BEGIN
  PERFORM "notify_live"(jsonb_build_object('t', 'session', 'session', OLD."id"));
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "Session_live" AFTER DELETE ON "Session"
  FOR EACH ROW EXECUTE FUNCTION "live_session_ended"();

CREATE FUNCTION "live_member_changed"() RETURNS trigger AS $$
BEGIN
  PERFORM "notify_live"(jsonb_build_object('t', 'member', 'user', OLD."userId"));
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "Member_live" AFTER UPDATE OF "role" OR DELETE ON "Member"
  FOR EACH ROW EXECUTE FUNCTION "live_member_changed"();

CREATE FUNCTION "live_comments_changed"() RETURNS trigger AS $$
BEGIN
  PERFORM "notify_live"(jsonb_build_object('t', 'comments', 'demo', COALESCE(NEW."demoId", OLD."demoId")));
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "Comment_live" AFTER INSERT OR UPDATE OR DELETE ON "Comment"
  FOR EACH ROW EXECUTE FUNCTION "live_comments_changed"();

CREATE FUNCTION "live_document_changed"() RETURNS trigger AS $$
BEGIN
  PERFORM "notify_live"(jsonb_build_object('t', 'doc', 'demo', NEW."demoId"));
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "CollabDocument_live" AFTER UPDATE OF "state" ON "CollabDocument"
  FOR EACH ROW WHEN (OLD."state" IS DISTINCT FROM NEW."state")
  EXECUTE FUNCTION "live_document_changed"();

-- Blurring gives a picture a new file under the same id.
CREATE FUNCTION "live_image_changed"() RETURNS trigger AS $$
BEGIN
  PERFORM "notify_live"(jsonb_build_object('t', 'image', 'workspace', NEW."workspaceId", 'asset', NEW."id"));
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "Asset_live" AFTER UPDATE OF "key" ON "Asset"
  FOR EACH ROW WHEN (OLD."key" IS DISTINCT FROM NEW."key")
  EXECUTE FUNCTION "live_image_changed"();

CREATE FUNCTION "live_demo_changed"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM "notify_live"(jsonb_build_object('t', 'gone', 'demo', OLD."id"));
  ELSE
    PERFORM "notify_live"(jsonb_build_object('t', 'published', 'demo', NEW."id"));
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "Demo_live_deleted" AFTER DELETE ON "Demo"
  FOR EACH ROW EXECUTE FUNCTION "live_demo_changed"();
CREATE TRIGGER "Demo_live_published" AFTER UPDATE OF "publishedVersionId" ON "Demo"
  FOR EACH ROW EXECUTE FUNCTION "live_demo_changed"();
