SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'UTC';

-- Historical submissions predate the local disclosure notice. Never create
-- facilitator reviews or reconstruct old evidence from today's editable content.
INSERT INTO abuse_report (legacy_reference, conversation_id, reporter_user_id,
                          target_field, reason, explanation, created_at)
SELECT 'conversation:' || id, conversation_id, author_id, 'legacy',
       CASE report_reason WHEN 'antisocial' THEN 'harassment'
                          WHEN 'sexual' THEN 'inappropriate'
                          ELSE report_reason::text END,
       report_explanation, created_at
FROM conversation_report
ON CONFLICT (legacy_reference) DO NOTHING;

INSERT INTO abuse_report (legacy_reference, opinion_id, reporter_user_id,
                          target_field, reason, explanation, created_at)
SELECT 'opinion:' || id, opinion_id, author_id, 'legacy',
       CASE report_reason WHEN 'antisocial' THEN 'harassment'
                          WHEN 'sexual' THEN 'inappropriate'
                          ELSE report_reason::text END,
       report_explanation, created_at
FROM opinion_report
ON CONFLICT (legacy_reference) DO NOTHING;

-- Open a site review without assigning an investigator or disposition.
INSERT INTO abuse_report_site_review (report_id, opened_at)
SELECT id, created_at FROM abuse_report
ON CONFLICT (report_id) DO NOTHING;
