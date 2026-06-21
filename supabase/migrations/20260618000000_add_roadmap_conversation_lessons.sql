alter table public.attempts
  add column if not exists timed_out boolean default false,
  add column if not exists response_time_ms integer;

alter table public.user_chapter_progress
  add column if not exists conversation_score double precision,
  add column if not exists conversation_attempts integer default 0,
  add column if not exists conversation_passed_at timestamp without time zone;

alter table public.lessons
  add column if not exists lesson_type varchar default 'drill',
  add column if not exists conversation_score double precision,
  add column if not exists conversation_summary text,
  add column if not exists conversation_strengths text,
  add column if not exists conversation_improvement_areas text,
  add column if not exists conversation_alternative_phrases text,
  add column if not exists conversation_transcript text,
  add column if not exists conversation_passed boolean default false;
