if (-f $agora_vue_maintenance_flag) {
    error_page 502 504 =503 /agora-maintenance.html;
}

location = /agora-maintenance.html {
    internal;
    access_log off;
    root /etc/nginx/conf.d/maintenance/vue;
    add_header Cache-Control no-store always;
    add_header Retry-After 30 always;
    add_header Referrer-Policy no-referrer always;
}
