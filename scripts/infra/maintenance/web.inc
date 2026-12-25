set $agora_paused 0;
if (-f /etc/nginx/conf.d/maintenance/enabled) { set $agora_paused $agora_document; }
if ($agora_paused) { return 419; }
