SET LOCAL lock_timeout = '5s';

UPDATE conversation_export_generation
SET pinned_closing = true
WHERE pinned_input_mode = 'closing';

DELETE FROM qv_plural_result_item item
USING qv_plural_result result
WHERE item.result_id = result.id AND result.input_mode = 'live';

DELETE FROM qv_plural_result WHERE input_mode = 'live';

DELETE FROM qv_plural_mapping_input pin
USING qv_plural_batch batch
WHERE pin.batch_id = batch.id AND batch.input_mode = 'live';

DELETE FROM qv_plural_batch WHERE input_mode = 'live';
