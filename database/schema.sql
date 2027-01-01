-- Fresh database only. Requires Neon Auth and Data API roles.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
SET LOCAL check_function_bodies = off;

CREATE OR REPLACE FUNCTION public.admin_set_user_role(target_user_id uuid, new_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ DECLARE caller_role text; target_role text; BEGIN
 IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
 SELECT p.role INTO caller_role FROM public.profiles p WHERE p.id=(SELECT auth.uid());
 IF caller_role IS NULL OR caller_role NOT IN ('admin','host') THEN RAISE EXCEPTION 'You do not have permission to change roles.'; END IF;
 IF target_user_id=(SELECT auth.uid()) THEN RAISE EXCEPTION 'You cannot change your own role.'; END IF;
 IF new_role IS NULL OR new_role NOT IN ('member','moderator','admin') THEN RAISE EXCEPTION 'Invalid role.'; END IF;
 SELECT p.role INTO target_role FROM public.profiles p WHERE p.id=target_user_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'User not found.'; END IF;
 IF target_role='host' THEN RAISE EXCEPTION 'You cannot change the host role.'; END IF;
 IF caller_role='admin' AND (target_role NOT IN ('member','moderator') OR new_role NOT IN ('member','moderator')) THEN RAISE EXCEPTION 'Admins can only manage members and moderators.'; END IF;
 UPDATE public.profiles SET role=new_role WHERE id=target_user_id;
END; $function$;

CREATE OR REPLACE FUNCTION public.create_my_profile(chosen_username text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ BEGIN
 IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
 IF chosen_username IS NULL OR chosen_username !~ '^[A-Za-z0-9_]{3,30}$' THEN RAISE EXCEPTION 'Username must be 3-30 characters using letters, numbers, or underscore.'; END IF;
 INSERT INTO public.profiles(id,username) VALUES ((SELECT auth.uid()),chosen_username) ON CONFLICT (id) DO NOTHING;
END; $function$;

CREATE OR REPLACE FUNCTION public.current_uid()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ SELECT auth.uid() $function$;

CREATE OR REPLACE FUNCTION public.prepare_my_account_deletion(expected_username text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  caller_id uuid := public.current_uid();
  actual_username text;
  moved_solutions bigint := 0;
  deleted_private_solutions bigint := 0;
  moved_suggestions bigint := 0;
  sentinel_id constant uuid := '00000000-0000-4000-8000-000000000001';
BEGIN
  IF caller_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'authentication_required';
  END IF;
  IF caller_id = sentinel_id THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'system_profile_cannot_be_deleted';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM neon_auth.session s
    WHERE s."userId" = caller_id
      AND s."createdAt" >= now() - interval '3 minutes'
      AND s."expiresAt" > now()
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'recent_password_confirmation_required';
  END IF;

  SELECT p.username INTO actual_username
  FROM public.profiles AS p WHERE p.id = caller_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('prepared', true, 'already_prepared', true,
      'solutions_moved', 0, 'private_solutions_deleted', 0, 'suggestions_moved', 0);
  END IF;
  IF actual_username IS DISTINCT FROM expected_username THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'username_mismatch';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles
    WHERE id = sentinel_id AND username = 'Deleted_User') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'deleted_user_profile_missing';
  END IF;

  DELETE FROM public.solutions
  WHERE user_id = caller_id AND is_public = false;
  GET DIAGNOSTICS deleted_private_solutions = ROW_COUNT;

  UPDATE public.solutions SET user_id = sentinel_id
  WHERE user_id = caller_id AND is_public = true;
  GET DIAGNOSTICS moved_solutions = ROW_COUNT;

  UPDATE public.problem_suggestions SET suggested_by = sentinel_id WHERE suggested_by = caller_id;
  GET DIAGNOSTICS moved_suggestions = ROW_COUNT;
  DELETE FROM public.profiles WHERE id = caller_id;

  RETURN jsonb_build_object('prepared', true, 'already_prepared', false,
    'solutions_moved', moved_solutions,
    'private_solutions_deleted', deleted_private_solutions,
    'suggestions_moved', moved_suggestions);
END;
$function$;

CREATE OR REPLACE FUNCTION public.protect_profile_role()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ DECLARE caller_role text; BEGIN
 IF OLD.role IS DISTINCT FROM NEW.role THEN
  IF (SELECT auth.uid()) IS NULL THEN RETURN NEW; END IF;
  SELECT p.role INTO caller_role FROM public.profiles p WHERE p.id=(SELECT auth.uid());
  IF caller_role IS NULL OR caller_role NOT IN ('admin','host') THEN RAISE EXCEPTION 'You do not have permission to change roles.'; END IF;
  IF NEW.id=(SELECT auth.uid()) THEN RAISE EXCEPTION 'You cannot change your own role.'; END IF;
  IF NEW.role IS NULL OR NEW.role NOT IN ('member','moderator','admin') THEN RAISE EXCEPTION 'Invalid role.'; END IF;
  IF OLD.role='host' THEN RAISE EXCEPTION 'You cannot change the host role.'; END IF;
  IF caller_role='admin' AND (OLD.role NOT IN ('member','moderator') OR NEW.role NOT IN ('member','moderator')) THEN RAISE EXCEPTION 'Admins can only manage members and moderators.'; END IF;
 END IF;
 RETURN NEW;
END; $function$;

CREATE OR REPLACE FUNCTION public.review_problem_suggestion(suggestion_id bigint, decision text, reviewer_note text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$ DECLARE reviewer_role text; suggestion_row public.problem_suggestions%ROWTYPE; new_problem_id bigint; BEGIN
 IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
 SELECT p.role INTO reviewer_role FROM public.profiles p WHERE p.id=(SELECT auth.uid());
 IF reviewer_role IS NULL OR reviewer_role NOT IN ('host','admin') THEN RAISE EXCEPTION 'Only hosts and admins can review suggestions.'; END IF;
 IF decision IS NULL OR decision NOT IN ('approved','rejected') THEN RAISE EXCEPTION 'Invalid decision.'; END IF;
 SELECT * INTO suggestion_row FROM public.problem_suggestions WHERE id=suggestion_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Suggestion not found.'; END IF;
 IF suggestion_row.status <> 'pending' THEN RAISE EXCEPTION 'This suggestion has already been reviewed.'; END IF;
 IF decision='approved' THEN
  INSERT INTO public.problems(title,statement,difficulty,topic,source,proposer,tags,proposer_note,see_also)
  VALUES(suggestion_row.title,suggestion_row.statement,suggestion_row.difficulty,suggestion_row.topic,suggestion_row.source,suggestion_row.proposer,suggestion_row.tags,suggestion_row.proposer_note,suggestion_row.see_also)
  RETURNING id INTO new_problem_id;
 END IF;
 UPDATE public.problem_suggestions SET status=decision,reviewed_by=(SELECT auth.uid()),reviewed_at=now(),review_note=reviewer_note,approved_problem_id=new_problem_id WHERE id=suggestion_id;
 RETURN new_problem_id;
END; $function$;

CREATE OR REPLACE FUNCTION public.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$ BEGIN NEW.updated_at=now(); RETURN NEW; END; $function$;

CREATE TABLE public.news (
  id bigint NOT NULL,
  title text NOT NULL,
  content text NOT NULL,
  category text DEFAULT 'Announcement'::text NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL);

CREATE TABLE public.problem_suggestions (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  title text NOT NULL,
  statement text NOT NULL,
  difficulty smallint,
  topic text,
  source text,
  proposer text,
  tags text[] DEFAULT '{}'::text[] NOT NULL,
  proposer_note text,
  see_also text[] DEFAULT '{}'::text[] NOT NULL,
  suggested_by uuid NOT NULL,
  status text DEFAULT 'pending'::text NOT NULL,
  reviewed_by uuid,
  reviewed_at timestamp with time zone,
  review_note text,
  approved_problem_id bigint,
  created_at timestamp with time zone DEFAULT now());

CREATE TABLE public.problems (
  id bigint NOT NULL,
  title text NOT NULL,
  statement text NOT NULL,
  difficulty smallint,
  created_at timestamp with time zone DEFAULT now(),
  topic text,
  source text,
  proposer text,
  tags text[] DEFAULT '{}'::text[] NOT NULL,
  proposer_note text,
  see_also text[] DEFAULT '{}'::text[] NOT NULL);

CREATE TABLE public.profiles (
  id uuid NOT NULL,
  username text NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  role text DEFAULT 'member'::text NOT NULL);

CREATE TABLE public.solutions (
  id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
  problem_id bigint NOT NULL,
  user_id uuid DEFAULT current_uid() NOT NULL,
  content text NOT NULL,
  is_public boolean DEFAULT false NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  updated_at timestamp with time zone DEFAULT now() NOT NULL);

ALTER TABLE public.problems ADD CONSTRAINT problems_difficulty_range CHECK (((difficulty >= 1) AND (difficulty <= 14)));

ALTER TABLE public.problems ADD CONSTRAINT problems_pkey PRIMARY KEY (id);

ALTER TABLE public.news ADD CONSTRAINT news_pkey PRIMARY KEY (id);

ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK ((role = ANY (ARRAY['member'::text, 'moderator'::text, 'admin'::text, 'host'::text])));

ALTER TABLE public.profiles ADD CONSTRAINT profiles_username_format CHECK ((username ~ '^[A-Za-z0-9_]{3,30}$'::text));

ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);

ALTER TABLE public.profiles ADD CONSTRAINT profiles_username_key UNIQUE (username);

ALTER TABLE public.solutions ADD CONSTRAINT solutions_content_check CHECK ((char_length(content) <= 20000));

ALTER TABLE public.solutions ADD CONSTRAINT solutions_pkey PRIMARY KEY (id);

ALTER TABLE public.problem_suggestions ADD CONSTRAINT problem_suggestions_difficulty_range CHECK (((difficulty IS NULL) OR ((difficulty >= 1) AND (difficulty <= 14))));

ALTER TABLE public.problem_suggestions ADD CONSTRAINT problem_suggestions_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])));

ALTER TABLE public.problem_suggestions ADD CONSTRAINT problem_suggestions_pkey PRIMARY KEY (id);

ALTER TABLE public.problem_suggestions ADD CONSTRAINT problem_suggestions_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES profiles(id) ON DELETE SET NULL;

ALTER TABLE public.problem_suggestions ADD CONSTRAINT problem_suggestions_approved_problem_id_fkey FOREIGN KEY (approved_problem_id) REFERENCES problems(id) ON DELETE SET NULL;

ALTER TABLE public.solutions ADD CONSTRAINT solutions_problem_id_fkey FOREIGN KEY (problem_id) REFERENCES problems(id) ON DELETE CASCADE;

ALTER TABLE public.solutions ADD CONSTRAINT solutions_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;

ALTER TABLE public.problem_suggestions ADD CONSTRAINT problem_suggestions_suggested_by_fkey FOREIGN KEY (suggested_by) REFERENCES profiles(id) ON DELETE CASCADE;

CREATE INDEX problem_suggestions_suggested_by_idx ON public.problem_suggestions USING btree (suggested_by);

CREATE INDEX solutions_user_id_idx ON public.solutions USING btree (user_id);

CREATE INDEX solutions_problem_id_idx ON public.solutions USING btree (problem_id);

CREATE TRIGGER solutions_set_updated_at BEFORE UPDATE ON public.solutions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER protect_profile_role_trigger BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION protect_profile_role();

ALTER TABLE public.news ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.problem_suggestions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.problems ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.solutions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own suggestions and admins can view all" ON public.problem_suggestions AS PERMISSIVE FOR SELECT TO authenticated USING (((suggested_by = ( SELECT auth.uid() AS uid)) OR (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND (p.role = ANY (ARRAY['host'::text, 'admin'::text])))))));

CREATE POLICY "Members and moderators can submit suggestions" ON public.problem_suggestions AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (((suggested_by = current_uid()) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = current_uid()) AND (p.role = ANY (ARRAY['member'::text, 'moderator'::text])))))));

CREATE POLICY "Delete own solutions" ON public.solutions AS PERMISSIVE FOR DELETE TO authenticated USING ((current_uid() = user_id));

CREATE POLICY "Update own solutions" ON public.solutions AS PERMISSIVE FOR UPDATE TO authenticated USING ((current_uid() = user_id)) WITH CHECK ((current_uid() = user_id));

CREATE POLICY "Insert own solutions" ON public.solutions AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((current_uid() = user_id));

CREATE POLICY "Read public or own solutions" ON public.solutions AS PERMISSIVE FOR SELECT TO public USING ((is_public OR (current_uid() = user_id)));

CREATE POLICY "Anyone can read news" ON public.news AS PERMISSIVE FOR SELECT TO anonymous, authenticated USING (true);

CREATE POLICY "Users update own profile" ON public.profiles AS PERMISSIVE FOR UPDATE TO authenticated USING ((current_uid() = id)) WITH CHECK ((current_uid() = id));

CREATE POLICY "Profiles are readable by everyone" ON public.profiles AS PERMISSIVE FOR SELECT TO public USING (true);

CREATE POLICY "Moderators and admins can update problems" ON public.problems AS PERMISSIVE FOR UPDATE TO authenticated USING ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = current_uid()) AND (p.role = ANY (ARRAY['moderator'::text, 'admin'::text, 'host'::text])))))) WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = current_uid()) AND (p.role = ANY (ARRAY['moderator'::text, 'admin'::text, 'host'::text]))))));

CREATE POLICY "Admins and hosts can add problems" ON public.problems AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.id = current_uid()) AND (p.role = ANY (ARRAY['admin'::text, 'host'::text]))))));

CREATE POLICY "Anyone can read problems" ON public.problems AS PERMISSIVE FOR SELECT TO public USING (true);

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anonymous, authenticated;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anonymous, authenticated;
GRANT USAGE ON SCHEMA public TO anonymous, authenticated;
GRANT SELECT ON profiles, solutions, problems, news TO anonymous, authenticated;
GRANT SELECT ON problem_suggestions TO authenticated;
GRANT DELETE ON solutions TO authenticated;
GRANT USAGE ON SEQUENCE solutions_id_seq, problem_suggestions_id_seq TO authenticated;

GRANT EXECUTE ON FUNCTION current_uid() TO authenticated;

GRANT EXECUTE ON FUNCTION current_uid() TO anonymous;

GRANT EXECUTE ON FUNCTION protect_profile_role() TO authenticated;

GRANT EXECUTE ON FUNCTION protect_profile_role() TO anonymous;

GRANT EXECUTE ON FUNCTION set_updated_at() TO authenticated;

GRANT EXECUTE ON FUNCTION set_updated_at() TO anonymous;

GRANT EXECUTE ON FUNCTION admin_set_user_role(uuid,text) TO authenticated;

GRANT EXECUTE ON FUNCTION create_my_profile(text) TO authenticated;

GRANT EXECUTE ON FUNCTION review_problem_suggestion(bigint,text,text) TO authenticated;

GRANT EXECUTE ON FUNCTION prepare_my_account_deletion(text) TO authenticated;

-- Restrict authenticated users to submitting suggestion content only.
-- Review state and approval metadata must be writable only by trusted review
-- paths (for example, the SECURITY DEFINER review_problem_suggestion RPC).

REVOKE INSERT ON TABLE public.problem_suggestions FROM authenticated;

GRANT INSERT (
  title,
  statement,
  difficulty,
  topic,
  source,
  proposer,
  tags,
  proposer_note,
  see_also,
  suggested_by
) ON TABLE public.problem_suggestions TO authenticated;
-- Restrict authenticated writes to fields used by the OBSCURMATH frontend.
-- System-managed identifiers, timestamps, and authorization fields remain protected.

-- Profiles: users may edit only their username. Role changes must go through
-- the trusted role-management path.
REVOKE INSERT, UPDATE ON TABLE public.profiles FROM authenticated;
REVOKE UPDATE (id, username, created_at, role)
  ON TABLE public.profiles FROM authenticated;
GRANT UPDATE (username) ON TABLE public.profiles TO authenticated;

-- Problems: retain the fields used by authorized problem creation/editing.
-- RLS remains responsible for restricting these operations to admin/host
-- for INSERT and moderator/admin/host for UPDATE.
REVOKE INSERT, UPDATE ON TABLE public.problems FROM authenticated;
REVOKE INSERT (
  id, title, statement, difficulty, created_at, topic, source,
  proposer, tags, proposer_note, see_also
), UPDATE (
  id, title, statement, difficulty, created_at, topic, source,
  proposer, tags, proposer_note, see_also
) ON TABLE public.problems FROM authenticated;

GRANT INSERT (
  title, statement, difficulty, topic, source,
  proposer, tags, proposer_note, see_also
) ON TABLE public.problems TO authenticated;
GRANT UPDATE (
  title, statement, difficulty, topic, source,
  proposer, tags, proposer_note, see_also
) ON TABLE public.problems TO authenticated;

-- Solutions: users may submit solutions and edit only their content/visibility.
-- user_id is assigned by its database default and protected by RLS.
REVOKE INSERT, UPDATE ON TABLE public.solutions FROM authenticated;
REVOKE INSERT (
  id, problem_id, user_id, content, is_public, created_at, updated_at
), UPDATE (
  id, problem_id, user_id, content, is_public, created_at, updated_at
) ON TABLE public.solutions FROM authenticated;

GRANT INSERT (problem_id, content, is_public)
  ON TABLE public.solutions TO authenticated;
GRANT UPDATE (content, is_public)
  ON TABLE public.solutions TO authenticated;


INSERT INTO profiles (id, username) VALUES ('00000000-0000-4000-8000-000000000001','Deleted_User');
COMMIT;
