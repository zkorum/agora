error_page 418 = @agora_maintenance;
error_page 419 =503 /agora-maintenance.html;

location = /api/maintenance {
    access_log off;
    include /etc/nginx/conf.d/maintenance/api.inc;
    add_header Access-Control-Allow-Origin $agora_maintenance_origin always;
    add_header Access-Control-Expose-Headers X-Agora-Maintenance always;
    add_header Vary Origin always;
    add_header Cache-Control no-store always;
    add_header X-Agora-Maintenance off always;
    return 204;
}

location @agora_maintenance {
    access_log off;
    default_type application/json;
    add_header Access-Control-Allow-Origin $agora_maintenance_origin always;
    add_header Access-Control-Allow-Methods "GET, POST, OPTIONS" always;
    add_header Access-Control-Allow-Headers "Authorization, Content-Type, Last-Event-ID, X-Agora-Display-Language-Source, X-Agora-Survey-Write-Ins" always;
    add_header Access-Control-Expose-Headers "X-Agora-Maintenance, Retry-After" always;
    add_header Vary Origin always;
    add_header Cache-Control no-store always;
    add_header Retry-After 30 always;
    add_header X-Agora-Maintenance on always;
    if ($request_method = OPTIONS) { return 204; }
    return 503 '{"code":"planned_maintenance"}';
}

location = /agora-maintenance.html {
    access_log off;
    internal;
    root /etc/nginx/conf.d/maintenance;
    add_header Cache-Control no-store always;
    add_header Retry-After 30 always;
    add_header Referrer-Policy no-referrer always;
}
