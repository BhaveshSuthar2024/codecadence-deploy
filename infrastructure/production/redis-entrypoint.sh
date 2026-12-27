#!/bin/sh
set -eu
umask 077
runtime=$(cat /run/secrets/redis_password)
operator=$(cat /run/secrets/redis_operator_password)
case "$runtime:$operator" in *[!a-f0-9:]*|'':*) exit 1;; esac
[ "${#runtime}" = 64 ] && [ "${#operator}" = 64 ] && [ "$runtime" != "$operator" ]
mkdir -p /tmp/redis
cat > /tmp/redis/redis.conf <<EOF
bind 0.0.0.0
protected-mode yes
port 6379
dir /data
appendonly yes
appendfsync always
maxmemory 192mb
maxmemory-policy noeviction
save ""
user default off
user cc_operator on >${operator} ~* &* +@all
user cc_runtime on >${runtime} ~bull:code-executions:* ~bull:code-submissions:* ~rate-limit:* %R~codecadence:runtime:resource-identity &bull:* +@all -@admin -flushdb -flushall +info +acl|whoami +client|setname +client|id
EOF
unset runtime operator
exec redis-server /tmp/redis/redis.conf
