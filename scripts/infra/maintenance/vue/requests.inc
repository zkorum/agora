map "$request_method:$http_accept" $agora_vue_maintenance_flag {
    default "";
    ~*^GET:.*text/html /etc/nginx/conf.d/maintenance/enabled;
}
