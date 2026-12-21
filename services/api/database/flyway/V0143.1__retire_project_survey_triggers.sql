DROP TRIGGER export_config_removal ON survey_config;
DROP FUNCTION clear_disabled_project_write_ins();
DROP FUNCTION fence_export_project_survey();

ALTER TABLE prioritization_ranking_source
    ADD CONSTRAINT ranking_source_project_question_fk
    FOREIGN KEY (project_id, project_question_id)
    REFERENCES survey_question (project_id, project_question_id) NOT VALID;

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM prioritization_ranking_source WHERE project_question_id IS NOT NULL) THEN
        ALTER TABLE prioritization_ranking_source VALIDATE CONSTRAINT ranking_source_project_question_fk;
    END IF;
END;
$$;
