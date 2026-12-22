SET LOCAL lock_timeout = '5s';

UPDATE conversation_draft
SET content = content - 'languageSettingsSource' - 'multilingualSetting'
WHERE content ?| ARRAY['languageSettingsSource', 'multilingualSetting'];

UPDATE conversation
SET language_settings_source = 'project_inherited'
WHERE language_settings_source = 'conversation_override';
