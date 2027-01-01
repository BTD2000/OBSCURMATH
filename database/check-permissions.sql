DO $check$
DECLARE
  actual text[];
BEGIN
  SELECT array_agg(attname::text ORDER BY attname) INTO actual
  FROM pg_attribute WHERE attrelid='public.problem_suggestions'::regclass
    AND attnum > 0 AND NOT attisdropped
    AND has_column_privilege('authenticated', attrelid, attnum, 'INSERT');
  IF actual IS DISTINCT FROM ARRAY['difficulty','proposer','proposer_note','see_also','source','statement','suggested_by','tags','title','topic']
    OR has_column_privilege('authenticated','public.profiles','role','UPDATE')
    OR has_column_privilege('authenticated','public.solutions','user_id','UPDATE')
    OR has_any_column_privilege('anonymous','public.problem_suggestions','INSERT')
    OR (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace
        AND relname IN ('profiles','solutions','problems','problem_suggestions','news') AND relrowsecurity) <> 5
  THEN RAISE EXCEPTION 'Unexpected public schema permissions'; END IF;
END $check$;
